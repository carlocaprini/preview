import { describe, expect, it, vi } from "vitest";
import { readJson } from "../src/api/body.ts";
import { routeAuthApi } from "../src/api/auth.ts";
import { authenticateOwner, createOwnerSession, OWNER_SESSION_COOKIE, rateLimitKey } from "../src/security/auth.ts";
import { cleanupSecurityState, consumeLimit } from "../src/security/rate-limit.ts";
import { handleRequest } from "../src/index.ts";
import type { PreviewExecutionContext } from "../src/types.ts";
import type { PreviewEnv } from "../src/types.ts";
import { SqliteD1 } from "./support/sqlite-d1.ts";

function fixture() {
  const db = new SqliteD1();
  const env = { DB: db as unknown as D1Database, OWNER_PASSWORD: "a synthetic test password", MCP_BEARER_TOKEN: "synthetic machine credential", SHARE_SIGNING_KEY: "synthetic test key long enough for signing", APP_ORIGIN: "https://app.test", CONTENT_ORIGIN: "https://content.test", ENVIRONMENT: "test" } as PreviewEnv;
  return { db, env };
}

describe("security hardening", () => {
  it("enforces JSON byte limits while consuming a stream", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('"1234')); controller.enqueue(new TextEncoder().encode('5678"')); },
      cancel() { cancelled = true; },
    });
    const request = new Request("https://app.test/", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    await expect(readJson(request, 5)).rejects.toThrow("too large");
    expect(cancelled).toBe(true);
    await expect(readJson(new Request("https://app.test/", {method:"POST",body:'"abc"'}), 5)).resolves.toBe("abc");
    await expect(readJson(new Request("https://app.test/", {method:"POST",body:'"é"'}), 3)).rejects.toThrow("too large");
  });

  it("atomically limits concurrent requests and recovers after the window", async () => {
    const { env } = fixture();
    const attempts = await Promise.all(Array.from({length: 20}, () => consumeLimit(env.DB, "test", 5, 60, 120000)));
    expect(attempts.filter(Boolean)).toHaveLength(5);
    expect(await consumeLimit(env.DB, "test", 5, 60, 180000)).toBe(true);
    await expect(consumeLimit({} as D1Database, "test", 5, 60)).rejects.toThrow();
  });

  it("revokes only the logged-out session and maintains expiry and rotation", async () => {
    const { env, db } = fixture();
    const one = await createOwnerSession(env);
    const two = await createOwnerSession(env);
    const cookie = (token: string) => `${OWNER_SESSION_COOKIE}=${token}`;
    const request = (token: string) => new Request("https://app.test/admin", {headers:{cookie:cookie(token)}});
    expect((await authenticateOwner(request(one), env)).authorized).toBe(true);
    const response = await routeAuthApi(new Request("https://app.test/api/auth/logout", {method:"POST", headers:{origin:env.APP_ORIGIN, cookie:cookie(one)}}), env);
    expect(response?.status).toBe(200);
    expect((await authenticateOwner(request(one), env)).authorized).toBe(false);
    expect((await authenticateOwner(request(two), env)).authorized).toBe(true);
    expect((await authenticateOwner(request(two), {...env, OWNER_PASSWORD:"rotated synthetic password"})).authorized).toBe(false);
    await cleanupSecurityState(env.DB, new Date(Date.now() + 13 * 3600000));
    expect((db.raw.prepare("SELECT count(*) AS n FROM owner_session").get() as {n:number}).n).toBe(0);
    await expect(authenticateOwner(request(two), {...env, DB: {} as D1Database})).rejects.toThrow();
  });

  it("enforces the machine limit and does not log source identifiers on storage failure", async () => {
    const { env, db } = fixture();
    const context = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as PreviewExecutionContext;
    const request = () => new Request("https://app.test/mcp", {headers:{authorization:"Bearer invalid", "cf-connecting-ip":"192.0.2.42"}});
    const key = await rateLimitKey(request(), env, "mcp");
    const window = Math.floor(Date.now() / 1000 / 300) * 300;
    db.raw.prepare("INSERT INTO security_rate_limit (bucket, window_start, count) VALUES (?, ?, ?)").run(key, window, 600);
    expect((await handleRequest(request(), env, context)).status).toBe(429);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await handleRequest(request(), {...env, DB: {} as D1Database}, context)).status).toBe(500);
      expect(JSON.stringify(log.mock.calls)).not.toContain("192.0.2.42");
      expect(JSON.stringify(log.mock.calls)).not.toContain("Bearer invalid");
    } finally { log.mockRestore(); }
  });

  it("limits login attempts per source while allowing another source", async () => {
    const {env} = fixture();
    const login = (ip: string, password: string) => routeAuthApi(new Request("https://app.test/api/auth/login", {method:"POST",headers:{origin:env.APP_ORIGIN,"cf-connecting-ip":ip}, body:JSON.stringify({password})}), env);
    const responses = await Promise.all(Array.from({length: 11}, () => login("192.0.2.1", "wrong")));
    expect(responses.filter(r => r?.status === 429)).toHaveLength(1);
    expect((await login("192.0.2.2", env.OWNER_PASSWORD))?.status).toBe(200);
  });
});
