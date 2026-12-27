import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { D1PublishingRepository } from "./data/repository.ts";
import { D1AssetStore } from "./data/assets.ts";
import { D1AdminRepository } from "./data/admin.ts";
import { D1ViewerRepository } from "./data/viewer.ts";
import { SHARE_LINK_ID_PATTERN } from "./domain/links.ts";
import { ContentSourceService } from "./services/content-source.ts";
import { D1PdfRepository, type PdfCompanionState } from "./data/pdf.ts";
import { PublishingService } from "./services/publishing.ts";
import type { PreviewEnv, PreviewExecutionContext } from "./types.ts";

const sourceFormat = z.enum(["html", "zip"]);
const manifest = z.array(
  z.object({
    path: z.string().min(1).max(512),
    size: z.number().int().nonnegative(),
    mediaType: z.string().optional(),
  }),
);
const shareLinkId = z.string().regex(SHARE_LINK_ID_PATTERN, "Invalid share link ID");

function result(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value as Record<string, unknown>,
  };
}

function pdfState(value: PdfCompanionState) {
  return {
    state: value.state,
    ...(value.id ? { pdfId: value.id } : {}),
    ...(value.fileName ? { fileName: value.fileName } : {}),
    ...(value.size !== undefined ? { size: value.size } : {}),
    ...(value.uploadedAt ? { uploadedAt: value.uploadedAt } : {}),
    ...(value.approvedVersionId !== undefined ? { approvedVersionId: value.approvedVersionId } : {}),
  };
}

function createServer(env: PreviewEnv): McpServer {
  const server = new McpServer({ name: "preview", version: "1.0.0" });
  const publishing = new PublishingService(
    new D1PublishingRepository(env.DB),
    new D1AssetStore(env.DB),
    env.APP_ORIGIN,
    env.SHARE_SIGNING_KEY,
  );
  const admin = new D1AdminRepository(env.DB, env.APP_ORIGIN, env.SHARE_SIGNING_KEY);
  const viewer = new D1ViewerRepository(env.DB);
  const source = new ContentSourceService(env.DB, env.APP_ORIGIN);
  const pdf = new D1PdfRepository(env.DB);

  server.registerTool(
    "preview_list_contents",
    {
      description: "List or find private Preview content by title with bounded, stable pagination. Returns metadata only.",
      inputSchema: z.object({
        query: z.string().max(160).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().max(2_048).nullable().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ query, limit, cursor }) => result(await admin.listContentsPage({ query, limit, cursor })),
  );

  server.registerTool(
    "preview_get_content",
    {
      description: "Inspect one private content item's current publication, sharing summary and PDF companion state without reading file bytes.",
      inputSchema: z.object({ contentId: z.string().uuid() }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId }) => {
      const content = await admin.contentMetadata(contentId);
      if (!content) throw new Error("Content not found");
      return result(content);
    },
  );

  const sharingSettings = z.object({ title: z.string(), description: z.string().nullable(), enabled: z.boolean() });
  server.registerTool(
    "preview_update_sharing_preview",
    {
      description: "Atomically update the document title and link-preview disclosure settings using the expected current state.",
      inputSchema: z.object({ contentId: z.string().uuid(), expected: sharingSettings, desired: sharingSettings }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, expected, desired }) => result(await admin.updateSharingPreview(contentId, expected, desired)),
  );

  server.registerTool(
    "preview_rename_content",
    {
      description: "Rename one Preview content item as shown in the owner admin Library. Does not change uploaded files, HTML versions, share links or analytics.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        expectedTitle: z.string().min(1).max(160),
        title: z.string().min(1).max(160),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, expectedTitle, title }) => result(await admin.renameContent(contentId, expectedTitle, title)),
  );

  server.registerTool(
    "preview_get_analytics",
    {
      description: "Read privacy-preserving aggregate views, visible time and completed PDF deliveries for content or one of its links.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        linkId: shareLinkId.nullable().optional(),
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, linkId, days }) => {
      const analytics = await admin.contentAnalytics({ contentId, linkId, days });
      if (!analytics) throw new Error("Content not found");
      return result(analytics);
    },
  );

  server.registerTool(
    "preview_list_share_links",
    {
      description: "List and recover existing labeled bearer share URLs for one private content item without creating new links.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        state: z.enum(["all", "active", "expired", "revoked"]).optional(),
        labelQuery: z.string().max(120).nullable().optional(),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().max(2_048).nullable().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, state, labelQuery, limit, cursor }) => {
      const links = await admin.listShareLinks({ contentId, state, labelQuery, limit, cursor });
      if (!links) throw new Error("Content not found");
      return result(links);
    },
  );

  server.registerTool(
    "preview_update_share_link_expiry",
    {
      description: "Change one existing non-revoked share link's expiry. Use null to make it indefinite.",
      inputSchema: z.object({
        linkId: shareLinkId,
        expiresAt: z.union([z.iso.datetime({ offset: true }), z.null()]),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ linkId, expiresAt }) => {
      const normalized = expiresAt === null ? null : new Date(expiresAt).toISOString();
      const updated = await viewer.updateLinkExpiryState(linkId, normalized);
      if (!updated) throw new Error("Share link not found");
      return result(updated);
    },
  );

  server.registerTool(
    "preview_revoke_share_link",
    {
      description: "Irreversibly revoke one existing share link. Repeated calls preserve the original revocation timestamp.",
      inputSchema: z.object({ linkId: shareLinkId }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ linkId }) => {
      const revoked = await viewer.revokeLinkState(linkId);
      if (!revoked) throw new Error("Share link not found");
      return result(revoked);
    },
  );

  server.registerTool(
    "preview_get_content_files",
    {
      description: "List the exact files in the single current active HTML/ZIP version and prepare authenticated private downloads.",
      inputSchema: z.object({ contentId: z.string().uuid() }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId }) => result(await source.manifest(contentId)),
  );

  server.registerTool(
    "preview_read_content_file",
    {
      description: "Read a small UTF-8 source file from the current active version, or return an authenticated download instruction.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        path: z.string().min(1).max(512),
        expectedActiveVersionId: z.string().uuid(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, path, expectedActiveVersionId }) =>
      result(await source.readText(contentId, expectedActiveVersionId, path)),
  );

  server.registerTool(
    "preview_start_pdf_upload",
    {
      description: "Start a guarded upload or replacement of the single private PDF companion and return MCP-Bearer transfer URLs.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        fileName: z.string().min(5).max(180),
        size: z.number().int().min(1).max(10 * 1024 * 1024),
        expectedActiveVersionId: z.string().uuid(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ contentId, fileName, size, expectedActiveVersionId }) =>
      result(await pdf.startUpload({
        contentId,
        fileName,
        size,
        expectedActiveVersionId,
        now: new Date(),
        appOrigin: env.APP_ORIGIN,
        transferBasePath: "/api/mcp/pdf/uploads",
      })),
  );

  server.registerTool(
    "preview_confirm_pdf_reuse",
    {
      description: "Explicitly approve the current retained PDF for exactly the current active HTML version.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        pdfId: z.string().uuid(),
        expectedActiveVersionId: z.string().uuid(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, pdfId, expectedActiveVersionId }) =>
      result(pdfState(await pdf.confirmReuse(contentId, pdfId, expectedActiveVersionId))),
  );

  server.registerTool(
    "preview_remove_pdf",
    {
      description: "Remove the expected current PDF companion without touching HTML, links or historical aggregate delivery counts.",
      inputSchema: z.object({ contentId: z.string().uuid(), expectedPdfId: z.string().uuid() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ contentId, expectedPdfId }) => {
      const removed = await pdf.removeExpected(contentId, expectedPdfId);
      if (!removed) throw new Error("Content not found");
      return result(removed);
    },
  );

  server.registerTool(
    "preview_create_content",
    {
      description: "Create private Preview content and return authenticated per-file transfer instructions.",
      inputSchema: z.object({ title: z.string(), sourceFormat, files: manifest }),
      annotations: { destructiveHint: false },
    },
    async ({ title, sourceFormat: format, files }) => result(await publishing.createContent({ title, sourceFormat: format, files })),
  );

  server.registerTool(
    "preview_upload_version",
    {
      description: "Stage a complete new version and return authenticated per-file transfer instructions.",
      inputSchema: z.object({ contentId: z.string().uuid(), sourceFormat, files: manifest }),
      annotations: { destructiveHint: false },
    },
    async ({ contentId, sourceFormat: format, files }) => result(await publishing.startVersion(contentId, format, files)),
  );

  server.registerTool(
    "preview_create_share_link",
    {
      description: "Create a labeled bearer link for the latest active version. The label identifies intent, not a verified reader.",
      inputSchema: z.object({
        contentId: z.string().uuid(),
        label: z.string().min(1).max(120),
        validForSeconds: z.number().int().nullable(),
      }),
      annotations: { destructiveHint: false },
    },
    async ({ contentId, label, validForSeconds }) =>
      result(await publishing.createShareLink({ contentId, label, validForSeconds })),
  );

  return server;
}

export function handleMcp(request: Request, env: PreviewEnv, ctx: PreviewExecutionContext): Promise<Response> {
  const appHost = new URL(env.APP_ORIGIN).hostname;
  const handler = createMcpHandler(() => createServer(env), {
    route: "/mcp",
    corsOptions: false,
    allowedHostnames: [appHost],
    allowedOriginHostnames: [appHost],
    responseMode: "json",
  });
  return handler(request, env, ctx);
}
