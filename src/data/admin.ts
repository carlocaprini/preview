import { normalizeSharingSettings, resolveSharingPreview, type SharingSettings } from "../domain/sharing-preview.ts";
import { decodeCursor, encodeCursor } from "../domain/cursor.ts";
import { shareTokenForId } from "../domain/links.ts";
import { D1PdfRepository } from "./pdf.ts";

type Row = Record<string, string | number | null>;

const UTC_DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 30;

function utcDay(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function utcRange(now: Date, length: number): { days: string[]; endExclusive: string } {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = today - (length - 1) * UTC_DAY_MS;
  return {
    days: Array.from({ length }, (_, index) => utcDay(start + index * UTC_DAY_MS)),
    endExclusive: utcDay(today + UTC_DAY_MS),
  };
}

function historyRange(now: Date): { days: string[]; endExclusive: string } {
  return utcRange(now, HISTORY_DAYS);
}

export interface ContentSummary {
  id: string;
  title: string;
  updatedAt: string;
  activeVersion: number | null;
  sourceFormat: string | null;
  linkCount: number;
  activeLinkCount: number;
  meaningfulViews: number;
  activeVisibleMs: number;
  pdfDownloadsServed: number;
}

export interface ContentListItem {
  contentId: string;
  title: string;
  updatedAt: string;
  hasActiveHtml: boolean;
  sourceFormat: string | null;
  activeLinkCount: number;
  meaningfulViews: number;
}

export interface ContentListPage {
  contents: ContentListItem[];
  nextCursor: string | null;
}

export interface ContentMetadata {
  contentId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  publication:
    | { state: "unpublished"; activeVersionId: null; sourceFormat: null; fileCount: 0; totalBytes: 0; activatedAt: null }
    | {
        state: "ready";
        activeVersionId: string;
        sourceFormat: string;
        fileCount: number;
        totalBytes: number;
        activatedAt: string;
      };
  sharing: { totalLinkCount: number; activeLinkCount: number };
  sharingPreview: ReturnType<typeof resolveSharingPreview>;
  pdfCompanion: {
    state: "none" | "current" | "outdated";
    pdfId?: string;
    fileName?: string;
    size?: number;
    uploadedAt?: string;
    approvedVersionId?: string | null;
  };
}

export interface RenameContentResult {
  contentId: string;
  previousTitle: string;
  title: string;
  updatedAt: string;
  changed: boolean;
}

export interface ContentAnalytics {
  scope: { contentId: string; linkId: string | null };
  allTime: {
    meaningfulViews: number;
    activeVisibleMs: number;
    pdfDownloadsServed: number;
    lastViewAt: string | null;
    lastPdfDownloadAt: string | null;
  };
  range: { startDay: string; endDay: string; timezone: "UTC" };
  daily: Array<{ day: string; meaningfulViews: number; activeVisibleMs: number; pdfDownloadsServed: number }>;
  meaning: string;
}

export type ShareLinkFilter = "all" | "active" | "expired" | "revoked";

export interface ShareLinkListPage {
  contentId: string;
  links: Array<{
    linkId: string;
    label: string;
    url: string;
    createdAt: string;
    expiresAt: string | null;
    revokedAt: string | null;
    state: "active" | "expired" | "revoked";
  }>;
  nextCursor: string | null;
}

interface ShareLinkCursor {
  v: 1;
  scope: "share-links";
  contentId: string;
  state: ShareLinkFilter;
  labelQuery: string;
  createdAt: string;
  linkId: string;
}

interface ContentCursor {
  v: 1;
  scope: "contents";
  query: string;
  updatedAt: string;
  id: string;
}

function literalLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function contentCursor(value: string, query: string): ContentCursor {
  const decoded = decodeCursor(value);
  if (
    decoded.v !== 1 ||
    decoded.scope !== "contents" ||
    decoded.query !== query ||
    typeof decoded.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(decoded.updatedAt)) ||
    typeof decoded.id !== "string" ||
    decoded.id.length === 0
  ) {
    throw new Error("Invalid cursor for this content query");
  }
  return decoded as unknown as ContentCursor;
}

function shareLinkCursor(
  value: string,
  expected: Pick<ShareLinkCursor, "contentId" | "state" | "labelQuery">,
): ShareLinkCursor {
  const decoded = decodeCursor(value);
  if (
    decoded.v !== 1 ||
    decoded.scope !== "share-links" ||
    decoded.contentId !== expected.contentId ||
    decoded.state !== expected.state ||
    decoded.labelQuery !== expected.labelQuery ||
    typeof decoded.createdAt !== "string" ||
    !Number.isFinite(Date.parse(decoded.createdAt)) ||
    typeof decoded.linkId !== "string" ||
    decoded.linkId.length === 0
  ) {
    throw new Error("Invalid cursor for this share-link query");
  }
  return decoded as unknown as ShareLinkCursor;
}

export class D1AdminRepository {
  constructor(
    private readonly db: D1Database,
    private readonly appOrigin: string,
    private readonly signingKey: string,
  ) {}

  async listContentsPage(input: {
    query?: string;
    limit?: number;
    cursor?: string | null;
    now?: Date;
  } = {}): Promise<ContentListPage> {
    const query = input.query?.trim() ?? "";
    const limit = input.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error("Limit must be an integer from 1 to 50");
    if (query.length > 160) throw new Error("Query must be at most 160 characters");
    const cursor = input.cursor ? contentCursor(input.cursor, query) : null;
    const conditions: string[] = [];
    const bindings: Array<string | number> = [];
    if (query) {
      conditions.push("c.title LIKE ? ESCAPE '\\' COLLATE NOCASE");
      bindings.push(`%${literalLike(query)}%`);
    }
    if (cursor) {
      conditions.push("(c.updated_at < ? OR (c.updated_at = ? AND c.id < ?))");
      bindings.push(cursor.updatedAt, cursor.updatedAt, cursor.id);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await this.db
      .prepare(
        `SELECT c.id,c.title,c.updated_at,cv.id AS active_version_id,cv.status,cv.source_format,
                (SELECT COUNT(*) FROM share_link sl
                  WHERE sl.content_id = c.id AND sl.revoked_at IS NULL
                    AND (sl.expires_at IS NULL OR sl.expires_at > ?)) AS active_link_count,
                (SELECT COALESCE(SUM(da.meaningful_views),0)
                   FROM share_link sl JOIN daily_aggregate da ON da.share_link_id = sl.id
                  WHERE sl.content_id = c.id) AS meaningful_views
           FROM content c
      LEFT JOIN content_version cv ON cv.id = c.active_version_id
           ${where}
       ORDER BY c.updated_at DESC,c.id DESC
          LIMIT ?`,
      )
      .bind((input.now ?? new Date()).toISOString(), ...bindings, limit + 1)
      .all<Row>();
    const pageRows = result.results.slice(0, limit);
    const contents = pageRows.map((row) => ({
      contentId: String(row.id),
      title: String(row.title),
      updatedAt: String(row.updated_at),
      hasActiveHtml: row.active_version_id !== null && row.status === "ready",
      sourceFormat: row.source_format === null ? null : String(row.source_format),
      activeLinkCount: Number(row.active_link_count),
      meaningfulViews: Number(row.meaningful_views),
    }));
    const last = pageRows.at(-1);
    return {
      contents,
      nextCursor:
        result.results.length > limit && last
          ? encodeCursor({ v: 1, scope: "contents", query, updatedAt: String(last.updated_at), id: String(last.id) })
          : null,
    };
  }

  async contentMetadata(contentId: string, now = new Date()): Promise<ContentMetadata | null> {
    const row = await this.db
      .prepare(
        `SELECT c.id,c.title,c.share_description,c.share_metadata_enabled,c.created_at,c.updated_at,c.active_version_id,
                cv.status,cv.source_format,cv.total_bytes,cv.activated_at,
                (SELECT COUNT(*) FROM version_asset va WHERE va.version_id = c.active_version_id) AS file_count,
                (SELECT COUNT(*) FROM share_link sl WHERE sl.content_id = c.id) AS total_link_count,
                (SELECT COUNT(*) FROM share_link sl
                  WHERE sl.content_id = c.id AND sl.revoked_at IS NULL
                    AND (sl.expires_at IS NULL OR sl.expires_at > ?)) AS active_link_count
           FROM content c
      LEFT JOIN content_version cv ON cv.id = c.active_version_id
          WHERE c.id = ?`,
      )
      .bind(now.toISOString(), contentId)
      .first<Row>();
    if (!row) return null;
    const pdf = await new D1PdfRepository(this.db).stateForContent(contentId);
    const ready = row.active_version_id !== null && row.status === "ready" && row.activated_at !== null;
    return {
      contentId: String(row.id),
      title: String(row.title),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      publication: ready
        ? {
            state: "ready",
            activeVersionId: String(row.active_version_id),
            sourceFormat: String(row.source_format),
            fileCount: Number(row.file_count),
            totalBytes: Number(row.total_bytes),
            activatedAt: String(row.activated_at),
          }
        : { state: "unpublished", activeVersionId: null, sourceFormat: null, fileCount: 0, totalBytes: 0, activatedAt: null },
      sharing: { totalLinkCount: Number(row.total_link_count), activeLinkCount: Number(row.active_link_count) },
      sharingPreview: this.sharingPreview(row),
      pdfCompanion: {
        state: pdf.state,
        ...(pdf.id ? { pdfId: pdf.id } : {}),
        ...(pdf.fileName ? { fileName: pdf.fileName } : {}),
        ...(pdf.size !== undefined ? { size: pdf.size } : {}),
        ...(pdf.uploadedAt ? { uploadedAt: pdf.uploadedAt } : {}),
        ...(pdf.approvedVersionId !== undefined ? { approvedVersionId: pdf.approvedVersionId } : {}),
      },
    };
  }

  private sharingPreview(row: Row) {
    return resolveSharingPreview({ title: String(row.title), description: row.share_description === null ? null : String(row.share_description), enabled: Number(row.share_metadata_enabled) === 1 }, this.appOrigin);
  }

  async updateSharingPreview(contentId: string, expectedInput: unknown, desiredInput: unknown, now = new Date()) {
    const expected = normalizeSharingSettings(expectedInput);
    const desired = normalizeSharingSettings(desiredInput);
    const read = () => this.db.prepare("SELECT title,share_description,share_metadata_enabled,updated_at FROM content WHERE id = ?").bind(contentId).first<Row>();
    const matches = (row: Row, settings: SharingSettings) => row.title === settings.title && row.share_description === settings.description && Number(row.share_metadata_enabled) === Number(settings.enabled);
    let row = await read();
    if (!row) throw new Error("Content not found");
    if (matches(row, desired)) return { contentId, changed: false, title: String(row.title), sharingPreview: this.sharingPreview(row), updatedAt: String(row.updated_at) };
    if (!matches(row, expected)) throw new Error("Content sharing preview changed");
    const updatedAt = now.toISOString();
    const update = await this.db.prepare("UPDATE content SET title = ?,share_description = ?,share_metadata_enabled = ?,updated_at = ? WHERE id = ? AND title = ? AND share_description IS ? AND share_metadata_enabled = ?")
      .bind(desired.title, desired.description, Number(desired.enabled), updatedAt, contentId, expected.title, expected.description, Number(expected.enabled)).run();
    row = await read();
    if (!row) throw new Error("Content not found");
    if ((update.meta.changes ?? 0) !== 1 && !matches(row, desired)) throw new Error("Content sharing preview changed");
    return { contentId, changed: (update.meta.changes ?? 0) === 1, title: String(row.title), sharingPreview: this.sharingPreview(row), updatedAt: String(row.updated_at) };
  }

  async renameContent(
    contentId: string,
    expectedTitle: string,
    title: string,
    now = new Date(),
  ): Promise<RenameContentResult> {
    const normalizedExpected = expectedTitle.trim();
    const normalizedTitle = title.trim();
    if (normalizedExpected.length < 1 || normalizedExpected.length > 160) {
      throw new Error("Expected title must be between 1 and 160 characters");
    }
    if (normalizedTitle.length < 1 || normalizedTitle.length > 160) {
      throw new Error("Title must be between 1 and 160 characters");
    }

    const current = await this.db
      .prepare("SELECT title,updated_at FROM content WHERE id = ?")
      .bind(contentId)
      .first<Row>();
    if (!current) throw new Error("Content not found");
    const currentTitle = String(current.title);
    if (currentTitle === normalizedTitle) {
      return {
        contentId,
        previousTitle: currentTitle,
        title: currentTitle,
        updatedAt: String(current.updated_at),
        changed: false,
      };
    }
    if (currentTitle !== normalizedExpected) throw new Error("Content title changed");

    const updatedAt = now.toISOString();
    const updated = await this.db
      .prepare("UPDATE content SET title = ?,updated_at = ? WHERE id = ? AND title = ?")
      .bind(normalizedTitle, updatedAt, contentId, normalizedExpected)
      .run();
    if ((updated.meta.changes ?? 0) !== 1) {
      const latest = await this.db.prepare("SELECT title,updated_at FROM content WHERE id = ?").bind(contentId).first<Row>();
      if (latest && String(latest.title) === normalizedTitle) {
        return {
          contentId,
          previousTitle: normalizedTitle,
          title: normalizedTitle,
          updatedAt: String(latest.updated_at),
          changed: false,
        };
      }
      throw new Error("Content title changed");
    }
    return { contentId, previousTitle: currentTitle, title: normalizedTitle, updatedAt, changed: true };
  }

  async contentAnalytics(input: {
    contentId: string;
    linkId?: string | null;
    days?: 7 | 30 | 90;
    now?: Date;
  }): Promise<ContentAnalytics | null> {
    const content = await this.db.prepare("SELECT id FROM content WHERE id = ?").bind(input.contentId).first<Row>();
    if (!content) return null;
    if (input.linkId) {
      const link = await this.db
        .prepare("SELECT id FROM share_link WHERE id = ? AND content_id = ?")
        .bind(input.linkId, input.contentId)
        .first<Row>();
      if (!link) throw new Error("Share link not found for this content");
    }
    const days = input.days ?? 30;
    if (![7, 30, 90].includes(days)) throw new Error("Days must be 7, 30 or 90");
    const range = utcRange(input.now ?? new Date(), days);
    const linkFilter = input.linkId ? "AND sl.id = ?" : "";
    const linkBindings = input.linkId ? [input.linkId] : [];
    const [totals, daily] = await Promise.all([
      this.db
        .prepare(
          `SELECT COALESCE(SUM(da.meaningful_views),0) AS meaningful_views,
                  COALESCE(SUM(da.active_visible_ms),0) AS active_visible_ms,
                  COALESCE(SUM(da.pdf_downloads_served),0) AS pdf_downloads_served,
                  MAX(da.last_view_at) AS last_view_at,
                  MAX(da.last_pdf_download_at) AS last_pdf_download_at
             FROM share_link sl LEFT JOIN daily_aggregate da ON da.share_link_id = sl.id
            WHERE sl.content_id = ? ${linkFilter}`,
        )
        .bind(input.contentId, ...linkBindings)
        .first<Row>(),
      this.db
        .prepare(
          `SELECT da.day,SUM(da.meaningful_views) AS meaningful_views,
                  SUM(da.active_visible_ms) AS active_visible_ms,
                  SUM(da.pdf_downloads_served) AS pdf_downloads_served
             FROM share_link sl JOIN daily_aggregate da ON da.share_link_id = sl.id
            WHERE sl.content_id = ? ${linkFilter} AND da.day >= ? AND da.day < ?
         GROUP BY da.day ORDER BY da.day ASC`,
        )
        .bind(input.contentId, ...linkBindings, range.days[0], range.endExclusive)
        .all<Row>(),
    ]);
    const recorded = new Map(daily.results.map((row) => [String(row.day), row]));
    return {
      scope: { contentId: input.contentId, linkId: input.linkId ?? null },
      allTime: {
        meaningfulViews: Number(totals?.meaningful_views ?? 0),
        activeVisibleMs: Number(totals?.active_visible_ms ?? 0),
        pdfDownloadsServed: Number(totals?.pdf_downloads_served ?? 0),
        lastViewAt: totals?.last_view_at === null || totals?.last_view_at === undefined ? null : String(totals.last_view_at),
        lastPdfDownloadAt:
          totals?.last_pdf_download_at === null || totals?.last_pdf_download_at === undefined
            ? null
            : String(totals.last_pdf_download_at),
      },
      range: { startDay: range.days[0]!, endDay: range.days.at(-1)!, timezone: "UTC" },
      daily: range.days.map((day) => {
        const row = recorded.get(day);
        return {
          day,
          meaningfulViews: Number(row?.meaningful_views ?? 0),
          activeVisibleMs: Number(row?.active_visible_ms ?? 0),
          pdfDownloadsServed: Number(row?.pdf_downloads_served ?? 0),
        };
      }),
      meaning: "Aggregated measurements, not identified or unique readers. PDF downloads count completed server deliveries.",
    };
  }

  async listShareLinks(input: {
    contentId: string;
    state?: ShareLinkFilter;
    labelQuery?: string | null;
    limit?: number;
    cursor?: string | null;
    now?: Date;
  }): Promise<ShareLinkListPage | null> {
    const content = await this.db.prepare("SELECT id FROM content WHERE id = ?").bind(input.contentId).first<Row>();
    if (!content) return null;
    const state = input.state ?? "all";
    const labelQuery = input.labelQuery?.trim() ?? "";
    const limit = input.limit ?? 20;
    if (!(["all", "active", "expired", "revoked"] as const).includes(state)) throw new Error("Invalid link state");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error("Limit must be an integer from 1 to 50");
    if (labelQuery.length > 120) throw new Error("Label query must be at most 120 characters");
    const cursor = input.cursor ? shareLinkCursor(input.cursor, { contentId: input.contentId, state, labelQuery }) : null;
    const now = (input.now ?? new Date()).toISOString();
    const conditions = ["sl.content_id = ?"];
    const bindings: Array<string | number> = [input.contentId];
    if (state === "active") {
      conditions.push("sl.revoked_at IS NULL", "(sl.expires_at IS NULL OR sl.expires_at > ?)");
      bindings.push(now);
    } else if (state === "expired") {
      conditions.push("sl.revoked_at IS NULL", "sl.expires_at IS NOT NULL", "sl.expires_at <= ?");
      bindings.push(now);
    } else if (state === "revoked") {
      conditions.push("sl.revoked_at IS NOT NULL");
    }
    if (labelQuery) {
      conditions.push("sl.label LIKE ? ESCAPE '\\' COLLATE NOCASE");
      bindings.push(`%${literalLike(labelQuery)}%`);
    }
    if (cursor) {
      conditions.push("(sl.created_at < ? OR (sl.created_at = ? AND sl.id < ?))");
      bindings.push(cursor.createdAt, cursor.createdAt, cursor.linkId);
    }
    const result = await this.db
      .prepare(
        `SELECT sl.id,sl.label,sl.created_at,sl.expires_at,sl.revoked_at
           FROM share_link sl
          WHERE ${conditions.join(" AND ")}
       ORDER BY sl.created_at DESC,sl.id DESC
          LIMIT ?`,
      )
      .bind(...bindings, limit + 1)
      .all<Row>();
    const pageRows = result.results.slice(0, limit);
    const links = await Promise.all(
      pageRows.map(async (row) => ({
        linkId: String(row.id),
        label: String(row.label),
        url: `${this.appOrigin}/s/${await shareTokenForId(String(row.id), this.signingKey)}`,
        createdAt: String(row.created_at),
        expiresAt: row.expires_at === null ? null : String(row.expires_at),
        revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
        state:
          row.revoked_at !== null
            ? ("revoked" as const)
            : row.expires_at !== null && Date.parse(String(row.expires_at)) <= Date.parse(now)
              ? ("expired" as const)
              : ("active" as const),
      })),
    );
    const last = pageRows.at(-1);
    return {
      contentId: input.contentId,
      links,
      nextCursor:
        result.results.length > limit && last
          ? encodeCursor({
              v: 1,
              scope: "share-links",
              contentId: input.contentId,
              state,
              labelQuery,
              createdAt: String(last.created_at),
              linkId: String(last.id),
            })
          : null,
    };
  }

  async listContents(now = new Date()): Promise<ContentSummary[]> {
    const result = await this.db
      .prepare(
        `SELECT c.id,c.title,c.updated_at,cv.sequence,cv.source_format,
                COUNT(DISTINCT sl.id) AS link_count,
                COUNT(DISTINCT CASE WHEN sl.revoked_at IS NULL AND (sl.expires_at IS NULL OR sl.expires_at > ?) THEN sl.id END) AS active_link_count,
                COALESCE(SUM(da.meaningful_views),0) AS meaningful_views,
                COALESCE(SUM(da.active_visible_ms),0) AS active_visible_ms,
                COALESCE(SUM(da.pdf_downloads_served),0) AS pdf_downloads_served
           FROM content c
      LEFT JOIN content_version cv ON cv.id = c.active_version_id
      LEFT JOIN share_link sl ON sl.content_id = c.id
      LEFT JOIN daily_aggregate da ON da.share_link_id = sl.id
       GROUP BY c.id,c.title,c.updated_at,cv.sequence,cv.source_format
       ORDER BY c.updated_at DESC`,
      )
      .bind(now.toISOString())
      .all<Row>();
    return result.results.map((row) => this.summary(row));
  }

  async contentDetail(contentId: string, now = new Date()) {
    const content = await this.db
      .prepare("SELECT id,title,share_description,share_metadata_enabled,active_version_id,created_at,updated_at FROM content WHERE id = ?")
      .bind(contentId)
      .first<Row>();
    if (!content) return null;

    const range = historyRange(now);

    const [currentVersion, links, aggregates, pdfCompanion] = await Promise.all([
      this.db
        .prepare(
          `SELECT id,sequence,status,source_format,total_bytes,created_at,activated_at
             FROM content_version WHERE id = ?`,
        )
        .bind(content.active_version_id)
        .all<Row>(),
      this.db
        .prepare(
          `SELECT sl.id,sl.label,sl.created_at,sl.expires_at,sl.revoked_at,
                  COALESCE(SUM(da.meaningful_views),0) AS meaningful_views,
                  COALESCE(SUM(da.active_visible_ms),0) AS active_visible_ms,
                  MAX(da.last_view_at) AS last_view_at,
                  COALESCE(SUM(da.pdf_downloads_served),0) AS pdf_downloads_served,
                  MAX(da.last_pdf_download_at) AS last_pdf_download_at
             FROM share_link sl
        LEFT JOIN daily_aggregate da ON da.share_link_id = sl.id
            WHERE sl.content_id = ?
         GROUP BY sl.id,sl.label,sl.created_at,sl.expires_at,sl.revoked_at
         ORDER BY sl.created_at DESC`,
        )
        .bind(contentId)
        .all<Row>(),
      this.db
        .prepare(
          `SELECT da.day,SUM(da.meaningful_views) AS meaningful_views,SUM(da.active_visible_ms) AS active_visible_ms,
                  SUM(da.pdf_downloads_served) AS pdf_downloads_served
             FROM daily_aggregate da JOIN share_link sl ON sl.id = da.share_link_id
            WHERE sl.content_id = ? AND da.day >= ? AND da.day < ?
         GROUP BY da.day ORDER BY da.day ASC`,
        )
        .bind(contentId, range.days[0], range.endExclusive)
        .all<Row>(),
      new D1PdfRepository(this.db).stateForContent(contentId),
    ]);

    return {
      id: String(content.id),
      title: String(content.title),
      sharingPreview: this.sharingPreview(content),
      createdAt: String(content.created_at),
      updatedAt: String(content.updated_at),
      activeVersionId: content.active_version_id === null ? null : String(content.active_version_id),
      versions: currentVersion.results.map((row) => ({
        id: String(row.id),
        sequence: Number(row.sequence),
        status: String(row.status),
        sourceFormat: String(row.source_format),
        totalBytes: Number(row.total_bytes),
        createdAt: String(row.created_at),
        activatedAt: row.activated_at === null ? null : String(row.activated_at),
      })),
      links: await Promise.all(
        links.results.map(async (row) => ({
          id: String(row.id),
          label: String(row.label),
          url: `${this.appOrigin}/s/${await shareTokenForId(String(row.id), this.signingKey)}`,
          createdAt: String(row.created_at),
          expiresAt: row.expires_at === null ? null : String(row.expires_at),
          revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
          state:
            row.revoked_at !== null
              ? "revoked"
              : row.expires_at !== null && Date.parse(String(row.expires_at)) <= now.getTime()
                ? "expired"
                : "active",
          meaningfulViews: Number(row.meaningful_views),
          activeVisibleMs: Number(row.active_visible_ms),
          lastViewAt: row.last_view_at === null ? null : String(row.last_view_at),
          pdfDownloadsServed: Number(row.pdf_downloads_served),
          lastPdfDownloadAt: row.last_pdf_download_at === null ? null : String(row.last_pdf_download_at),
        })),
      ),
      aggregates: (() => {
        const recorded = new Map(aggregates.results.map((row) => [String(row.day), row]));
        return range.days.map((day) => {
          const row = recorded.get(day);
          return {
            day,
            meaningfulViews: Number(row?.meaningful_views ?? 0),
            activeVisibleMs: Number(row?.active_visible_ms ?? 0),
            pdfDownloadsServed: Number(row?.pdf_downloads_served ?? 0),
          };
        });
      })(),
      aggregateRange: { startDay: range.days[0], endDay: range.days[HISTORY_DAYS - 1], timezone: "UTC" },
      pdfCompanion,
    };
  }

  private summary(row: Row): ContentSummary {
    return {
      id: String(row.id),
      title: String(row.title),
      updatedAt: String(row.updated_at),
      activeVersion: row.sequence === null ? null : Number(row.sequence),
      sourceFormat: row.source_format === null ? null : String(row.source_format),
      linkCount: Number(row.link_count),
      activeLinkCount: Number(row.active_link_count),
      meaningfulViews: Number(row.meaningful_views),
      activeVisibleMs: Number(row.active_visible_ms),
      pdfDownloadsServed: Number(row.pdf_downloads_served),
    };
  }
}
