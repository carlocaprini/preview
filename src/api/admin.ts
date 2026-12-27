import { apiError, json } from "../http.ts";
import { D1AdminRepository } from "../data/admin.ts";
import { readJson } from "./body.ts";
import type { PreviewEnv } from "../types.ts";

export async function routeAdminApi(request: Request, env: PreviewEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const repository = new D1AdminRepository(env.DB, env.APP_ORIGIN, env.SHARE_SIGNING_KEY);
  if (request.method === "GET" && url.pathname === "/api/admin/contents") {
    return json({ contents: await repository.listContents() });
  }
  const detail = url.pathname.match(/^\/api\/admin\/contents\/([^/]+)$/u);
  if (request.method === "GET" && detail?.[1]) {
    const content = await repository.contentDetail(detail[1]);
    return content ? json(content) : apiError("not_found", "Content not found", 404);
  }
  const sharing = url.pathname.match(/^\/api\/admin\/contents\/([^/]+)\/sharing-preview$/u);
  if (request.method === "PATCH" && sharing?.[1]) {
    try {
      const body = await readJson<{ expected: unknown; desired: unknown }>(request);
      return json(await repository.updateSharingPreview(sharing[1], body.expected, body.desired));
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      const message = /^(Content not found|Content sharing preview changed|Invalid sharing preview settings|Title must|Description must|Enabled must|Request body)/u.test(detail) ? detail : "Invalid sharing preview settings";
      const status = message === "Content not found" ? 404 : message === "Content sharing preview changed" ? 409 : 400;
      return apiError(status === 409 ? "stale_write" : status === 404 ? "not_found" : "invalid_settings", message, status);
    }
  }
  return null;
}
