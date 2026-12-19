import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  AntiScrapingGuard,
  InMemoryGuardStateStore,
  SqliteGuardStateStore,
} from "@uiux-agent/core";
import type { TenantPolicy } from "@uiux-agent/schema";
import { createStudioApp } from "../packages/studio/src/app.js";
import { STUDIO_ACCESS_COOKIE } from "../packages/studio/src/studio-security.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const POLICY: TenantPolicy = {
  tenantId: "tenant-a",
  apiKey: "tenant-a-key-0001",
  namespaces: ["default"],
  allowSpecializedExport: false,
  maxRequestsPerMinute: 3,
  maxUniqueComponentsPerHour: 2,
};

describe("persistent guard counters", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  function tempDb(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "uiux-guard-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return path.join(dir, "guard.sqlite");
  }

  it("keeps rate limits across a restart and across processes sharing the file", () => {
    const dbPath = tempDb();
    const now = 1_000_000;
    const first = new SqliteGuardStateStore(dbPath);
    const guardA = new AntiScrapingGuard(undefined, first);
    expect(guardA.checkRateLimit(POLICY, "default", now).allowed).toBe(true);
    expect(guardA.checkRateLimit(POLICY, "default", now + 1).allowed).toBe(true);
    first.close();

    // A fresh gateway instance on the same database sees the earlier requests.
    const second = new SqliteGuardStateStore(dbPath);
    const third = new SqliteGuardStateStore(dbPath);
    cleanups.push(() => second.close(), () => third.close());
    const guardB = new AntiScrapingGuard(undefined, second);
    const guardC = new AntiScrapingGuard(undefined, third);
    expect(guardB.checkRateLimit(POLICY, "default", now + 2).allowed).toBe(true);
    expect(guardC.checkRateLimit(POLICY, "default", now + 3)).toMatchObject({ allowed: false, statusCode: 429 });

    // The window still slides.
    expect(guardC.checkRateLimit(POLICY, "default", now + 61_000).allowed).toBe(true);
  });

  it("keeps the unique-exposure ceiling across a restart", () => {
    const dbPath = tempDb();
    const now = 5_000_000;
    const first = new SqliteGuardStateStore(dbPath);
    expect(new AntiScrapingGuard(undefined, first).recordAndCheckExposure(POLICY, "default", ["a", "b"], now).allowed).toBe(true);
    first.close();

    const second = new SqliteGuardStateStore(dbPath);
    cleanups.push(() => second.close());
    const guard = new AntiScrapingGuard(undefined, second);
    // Re-exposing known components is fine; a third unique one is not.
    expect(guard.recordAndCheckExposure(POLICY, "default", ["a"], now + 10).allowed).toBe(true);
    expect(guard.recordAndCheckExposure(POLICY, "default", ["c"], now + 20)).toMatchObject({ allowed: false, statusCode: 429 });
    // After an hour the old exposures expire.
    expect(guard.recordAndCheckExposure(POLICY, "default", ["c"], now + 3_600_100).allowed).toBe(true);
  });

  it("keeps the in-memory default behaviour", () => {
    const guard = new AntiScrapingGuard(undefined, new InMemoryGuardStateStore());
    for (let i = 0; i < 3; i++) expect(guard.checkRateLimit(POLICY, "default", 10 + i).allowed).toBe(true);
    expect(guard.checkRateLimit(POLICY, "default", 20).allowed).toBe(false);
    expect(guard.recordAndCheckExposure(POLICY, "default", ["x", "y", "z"], 30).allowed).toBe(false);
  });
});

describe("Studio local access protection", () => {
  const options = { styleLibDir: path.join(rootDir, "style-library"), resolveDir: path.join(rootDir, "packages/studio") };
  const open = createStudioApp(options);
  const guarded = createStudioApp({ ...options, accessToken: "studio-token-0001" });
  const api = "/api/components/shadcn/accordion";

  beforeAll(async () => {
    await Promise.all([open.ready(), guarded.ready()]);
  }, 60_000);

  it("serves the same-origin UI and API on loopback", async () => {
    expect((await open.app.request("http://127.0.0.1:3100/")).status).toBe(200);
    const res = await open.app.request(`http://127.0.0.1:3100${api}`, {
      headers: { host: "127.0.0.1:3100", "sec-fetch-site": "same-origin" },
    });
    expect(res.status).toBe(200);
    const sameOrigin = await open.app.request(`http://localhost:3100${api}`, {
      headers: { host: "localhost:3100", origin: "http://localhost:3100" },
    });
    expect(sameOrigin.status).toBe(200);
  });

  it("rejects DNS-rebound host names", async () => {
    const res = await open.app.request(`http://evil.example:3100${api}`, {
      headers: { host: "evil.example:3100" },
    });
    expect(res.status).toBe(403);
  });

  it("rejects cross-site and sandboxed-frame API requests", async () => {
    const csrf = await open.app.request(`http://127.0.0.1:3100${api}`, {
      headers: { host: "127.0.0.1:3100", origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    });
    expect(csrf.status).toBe(403);
    const sandboxed = await open.app.request(`http://127.0.0.1:3100${api}`, {
      headers: { host: "127.0.0.1:3100", origin: "null" },
    });
    expect(sandboxed.status).toBe(403);
    // Vendor modules stay loadable from sandboxed previews.
    const vendor = await open.app.request("http://127.0.0.1:3100/vendor/react.mjs", { headers: { origin: "null" } });
    expect(vendor.status).toBe(200);
  });

  it("requires the access token when one is configured", async () => {
    const app = guarded.app;
    const base = "http://192.168.1.20:3100";
    const host = { host: "192.168.1.20:3100" };

    expect((await app.request(`${base}/`, { headers: host })).status).toBe(401);
    expect((await app.request(`${base}${api}`, { headers: host })).status).toBe(401);
    expect((await app.request(`${base}/?token=wrong`, { headers: host })).status).toBe(401);
    expect((await app.request(`${base}/vendor/react.mjs`, { headers: host })).status).toBe(200);
    expect((await app.request(`${base}/favicon.png`, { headers: host })).status).toBe(200);
    expect((await app.request(`${base}/studio-assets/oculi-logo.png`, { headers: host })).status).toBe(401);
    expect((await app.request(`${base}/studio-assets/opening-hero.mjs`, { headers: host })).status).toBe(401);
    expect((await app.request(`${base}/studio-assets/hero/poster-roman-monolith.png`, { headers: host })).status).toBe(401);

    const login = await app.request(`${base}/?token=studio-token-0001`, { headers: host });
    expect(login.status).toBe(303);
    const cookie = login.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${STUDIO_ACCESS_COOKIE}=`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);

    const withCookie = await app.request(`${base}${api}`, {
      headers: { ...host, cookie: cookie.split(";")[0]! },
    });
    expect(withCookie.status).toBe(200);
    expect(
      (
        await app.request(`${base}/studio-assets/oculi-logo.png`, {
          headers: { ...host, cookie: cookie.split(";")[0]! },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`${base}/studio-assets/opening-hero.mjs`, {
          headers: { ...host, cookie: cookie.split(";")[0]! },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`${base}/studio-assets/hero/poster-roman-monolith.png`, {
          headers: { ...host, cookie: cookie.split(";")[0]! },
        })
      ).status,
    ).toBe(200);
    const withBearer = await app.request(`${base}${api}`, {
      headers: { ...host, authorization: "Bearer studio-token-0001" },
    });
    expect(withBearer.status).toBe(200);
    expect(
      (
        await app.request(`${base}/studio-assets/oculi-logo.png`, {
          headers: { ...host, authorization: "Bearer studio-token-0001" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`${base}/studio-assets/hero/poster-roman-monolith.png`, {
          headers: { ...host, authorization: "Bearer studio-token-0001" },
        })
      ).status,
    ).toBe(200);
  });
});
