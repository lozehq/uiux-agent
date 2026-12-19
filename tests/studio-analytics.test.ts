import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createStudioApp,
  isBotUserAgent,
  parseUserAgentInfo,
  renderAnalyticsDashboardHtml,
  StudioAnalyticsStore,
} from "../packages/studio/src/index.js";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const ADMIN_KEY = "oculi-test-admin-secret-2026";

describe("StudioAnalyticsStore unit invariants", () => {
  it("hashes visitors with a daily rotating salt and never persists plaintext IPs", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "oculi-analytics-"));
    const dbPath = path.join(dir, "analytics.sqlite");
    const store = new StudioAnalyticsStore({ dbPath, flushIntervalMs: 0 });
    try {
      const day1Morning = Date.UTC(2026, 6, 10, 8, 0, 0);
      const day1Afternoon = Date.UTC(2026, 6, 10, 14, 0, 0);
      const day2Morning = Date.UTC(2026, 6, 11, 8, 0, 0);
      const secretIp = "203.0.113.42";

      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: secretIp,
        userAgent: BROWSER_UA,
        host: "oculi.example.com",
        nowMs: day1Morning,
      });
      store.record({
        eventType: "pageview",
        path: "/preview/shadcn/accordion",
        clientIp: secretIp,
        userAgent: BROWSER_UA,
        host: "oculi.example.com",
        nowMs: day1Afternoon,
      });
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: secretIp,
        userAgent: BROWSER_UA,
        host: "oculi.example.com",
        nowMs: day2Morning,
      });

      const db = new DatabaseSync(dbPath, { readOnly: true });
      const rows = db
        .prepare("SELECT day_bucket, visitor_hash, path FROM analytics_events ORDER BY ts_ms ASC")
        .all() as Array<{ day_bucket: string; visitor_hash: string; path: string }>;
      db.close();

      expect(rows).toHaveLength(3);
      expect(rows[0]!.visitor_hash).toBe(rows[1]!.visitor_hash);
      expect(rows[2]!.visitor_hash).not.toBe(rows[0]!.visitor_hash);
      for (const row of rows) {
        expect(row.visitor_hash).not.toContain(secretIp);
        expect(row.visitor_hash).toMatch(/^[0-9a-f]{24}$/);
      }
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("deduplicates rapid F5 reloads within 30 seconds while counting visits after the window", () => {
    const store = new StudioAnalyticsStore({ dbPath: ":memory:", flushIntervalMs: 0 });
    try {
      const t0 = Date.now() - 60_000;
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "198.51.100.10",
        userAgent: BROWSER_UA,
        host: "127.0.0.1:3100",
        nowMs: t0,
      });
      // Repeat reload 5s later -> suppressed by anti-F5 guard.
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "198.51.100.10",
        userAgent: BROWSER_UA,
        host: "127.0.0.1:3100",
        nowMs: t0 + 5_000,
      });
      // Reload 35s later -> counted as a new pageview, still 1 UV.
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "198.51.100.10",
        userAgent: BROWSER_UA,
        host: "127.0.0.1:3100",
        nowMs: t0 + 35_000,
      });

      const summary = store.getSummary("today");
      expect(summary.totals.pv).toBe(2);
      expect(summary.totals.uv).toBe(1);
    } finally {
      store.close();
    }
  });

  it("isolates search crawlers into botHits without inflating PV/UV, while counting API clients on /api/v1/*", () => {
    expect(isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 HeadlessChrome/131.0.0.0")).toBe(true);
    expect(isBotUserAgent(BROWSER_UA)).toBe(false);
    expect(parseUserAgentInfo("curl/8.7.1", "api_code_fetch")).toEqual({
      deviceType: "api",
      browser: "API Client",
      os: "Server/CLI",
      isBot: false,
    });

    const store = new StudioAnalyticsStore({ dbPath: ":memory:", flushIntervalMs: 0 });
    try {
      const now = Date.now();
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "66.249.66.1",
        userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        host: "oculi.example.com",
        nowMs: now,
      });
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "203.0.113.8",
        userAgent: MOBILE_UA,
        host: "oculi.example.com",
        nowMs: now,
      });
      store.record({
        eventType: "api_code_fetch",
        path: "/api/v1/components/UI-SHADCN-0001/code",
        clientIp: "203.0.113.99",
        userAgent: "curl/8.7.1",
        host: "oculi.example.com",
        targetCode: "UI-SHADCN-0001",
        nowMs: now,
      });

      const summary = store.getSummary("today");
      expect(summary.totals.pv).toBe(1);
      expect(summary.totals.uv).toBe(1);
      expect(summary.totals.botHits).toBe(1);
      expect(summary.totals.apiCalls).toBe(1);
      expect(summary.topComponents[0]?.code).toBe("UI-SHADCN-0001");
      expect(summary.topComponents[0]?.apiCalls).toBe(1);
      expect(summary.devices.find((d) => d.device === "mobile")?.count).toBe(1);
    } finally {
      store.close();
    }
  });

  it("prunes analytics records older than retentionDays", () => {
    const store = new StudioAnalyticsStore({ dbPath: ":memory:", flushIntervalMs: 0, retentionDays: 30 });
    try {
      const now = Date.now();
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "198.51.100.1",
        userAgent: BROWSER_UA,
        host: "oculi.example.com",
        nowMs: now - 45 * 86_400_000,
      });
      // Recording an event on a new day rotates the salt and prunes events older than retentionDays.
      store.record({
        eventType: "pageview",
        path: "/",
        clientIp: "198.51.100.2",
        userAgent: BROWSER_UA,
        host: "oculi.example.com",
        nowMs: now,
      });

      expect(store.getSummary("all").totals.pv).toBe(1);
    } finally {
      store.close();
    }
  });
});

describe("OCULI Studio analytics integration & public website isolation", () => {
  it("renders /admin/analytics HTML with syntactically valid inline JavaScript", () => {
    const html = renderAnalyticsDashboardHtml({ publicMode: true, hasAdminKey: true });
    expect(html).toContain("OCULI · 网站流量与组件调用后台");
    expect(html).toContain("/api/admin/analytics/summary");
    expect(html).toContain("/admin/logout");

    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    expect(scripts.length).toBeGreaterThanOrEqual(2);
    for (const script of scripts) {
      expect(() => new Function(script)).not.toThrow();
    }
  });

  it("tracks real pageviews, /api/v1 code fetches, and /api/pulse beacons in Studio", async () => {
    const studio = createStudioApp({ analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      const listRes = await studio.app.request("http://127.0.0.1:3100/api/v1/components?limit=2", {
        headers: { "user-agent": "curl/8.7.1" },
      });
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as { items: Array<{ code: string }> };
      const code1 = listBody.items[0]!.code;
      const code2 = listBody.items[1]!.code;

      // Human pageview with referrer & utm_source
      const homeRes = await studio.app.request("http://127.0.0.1:3100/?utm_source=github", {
        headers: {
          "user-agent": BROWSER_UA,
          referer: "https://github.com/oculi-ui",
        },
      });
      expect(homeRes.status).toBe(200);

      // Single & batch code API calls
      const codeRes = await studio.app.request(
        `http://127.0.0.1:3100/api/v1/components/${encodeURIComponent(code1)}/code`,
        { headers: { "user-agent": "curl/8.7.1" } },
      );
      expect(codeRes.status).toBe(200);

      const batchRes = await studio.app.request("http://127.0.0.1:3100/api/v1/components/code/batch", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3100",
          "sec-fetch-site": "same-origin",
          "user-agent": BROWSER_UA,
        },
        body: JSON.stringify({ codes: [code1, code2] }),
      });
      expect(batchRes.status).toBe(200);

      // First-party /api/pulse beacons (both JSON and sendBeacon text/plain)
      const inspectPulse = await studio.app.request("http://127.0.0.1:3100/api/pulse", {
        method: "POST",
        headers: {
          "content-type": "text/plain;charset=UTF-8",
          origin: "http://127.0.0.1:3100",
          "sec-fetch-site": "same-origin",
          "user-agent": BROWSER_UA,
        },
        body: JSON.stringify({ event: "component_inspect", targetCode: code1 }),
      });
      expect(inspectPulse.status).toBe(204);

      const copyPulse = await studio.app.request("http://127.0.0.1:3100/api/pulse", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3100",
          "sec-fetch-site": "same-origin",
          "user-agent": BROWSER_UA,
        },
        body: JSON.stringify({ event: "code_copy", targetCode: code1 }),
      });
      expect(copyPulse.status).toBe(204);

      const engagePulse = await studio.app.request("http://127.0.0.1:3100/api/pulse", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3100",
          "sec-fetch-site": "same-origin",
          "user-agent": BROWSER_UA,
        },
        body: JSON.stringify({ event: "engagement", durationMs: 18_500 }),
      });
      expect(engagePulse.status).toBe(204);

      // Verify summary JSON & dashboard HTML
      const summaryRes = await studio.app.request(
        "http://127.0.0.1:3100/api/admin/analytics/summary?range=today",
      );
      expect(summaryRes.status).toBe(200);
      const summary = (await summaryRes.json()) as {
        onlineNow: number;
        totals: {
          pv: number;
          uv: number;
          apiCalls: number;
          componentInspects: number;
          codeCopies: number;
          avgDurationMs: number;
        };
        topComponents: Array<{ code: string; apiCalls: number; inspects: number; copies: number; total: number }>;
        topReferrers: Array<{ referrer: string; visits: number; uv: number }>;
        topUtmSources: Array<{ source: string; visits: number }>;
      };

      expect(summary.onlineNow).toBeGreaterThanOrEqual(1);
      expect(summary.totals.pv).toBe(1);
      expect(summary.totals.uv).toBe(1);
      // 1 catalog list + 1 single code fetch + 2 codes in batch = 4 API records
      expect(summary.totals.apiCalls).toBe(4);
      expect(summary.totals.componentInspects).toBe(1);
      expect(summary.totals.codeCopies).toBe(1);
      expect(summary.totals.avgDurationMs).toBe(18_500);

      const top1 = summary.topComponents.find((c) => c.code === code1);
      expect(top1).toBeDefined();
      expect(top1!.apiCalls).toBe(2);
      expect(top1!.inspects).toBe(1);
      expect(top1!.copies).toBe(1);
      expect(summary.topReferrers[0]?.referrer).toBe("github.com");
      expect(summary.topUtmSources[0]?.source).toBe("github");

      const pageRes = await studio.app.request("http://127.0.0.1:3100/admin/analytics");
      expect(pageRes.status).toBe(200);
      expect(await pageRes.text()).toContain("OCULI · 网站流量与组件调用后台");
    } finally {
      studio.analytics.close();
    }
  });

  it("ignores spoofed X-Forwarded-For unless trustProxy is enabled", async () => {
    const noProxy = createStudioApp({
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
      trustProxy: false,
    });
    const withProxy = createStudioApp({
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
      trustProxy: true,
    });
    try {
      for (const ip of ["198.51.100.1", "198.51.100.2"]) {
        await noProxy.app.request("http://127.0.0.1:3100/", {
          headers: { "user-agent": BROWSER_UA, "x-forwarded-for": ip },
        });
        await withProxy.app.request("http://127.0.0.1:3100/", {
          headers: { "user-agent": BROWSER_UA, "cf-connecting-ip": ip },
        });
      }

      expect(noProxy.analytics.getSummary("today").totals.uv).toBe(1);
      expect(withProxy.analytics.getSummary("today").totals.uv).toBe(2);
    } finally {
      noProxy.analytics.close();
      withProxy.analytics.close();
    }
  }, 60_000);

  it("in publicMode opens public site and /api/v1/* while strictly gating /admin/*, /traces, and /api/sync/reload", async () => {
    const studio = createStudioApp({
      publicMode: true,
      adminKey: ADMIN_KEY,
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
    });
    try {
      // Public site & open component API work under an external public hostname without credentials.
      const homeRes = await studio.app.request("https://oculi.example.com/", {
        headers: { host: "oculi.example.com", "user-agent": BROWSER_UA },
      });
      expect(homeRes.status).toBe(200);

      const apiRes = await studio.app.request("https://oculi.example.com/api/v1/components?limit=1", {
        headers: {
          host: "oculi.example.com",
          origin: "https://external-client.dev",
          "sec-fetch-site": "cross-site",
          "user-agent": "curl/8.7.1",
        },
      });
      expect(apiRes.status).toBe(200);
      expect(apiRes.headers.get("access-control-allow-origin")).toBe("*");

      const preflight = await studio.app.request("https://oculi.example.com/api/v1/components/code/batch", {
        method: "OPTIONS",
        headers: {
          host: "oculi.example.com",
          origin: "https://external-client.dev",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("*");

      // Unauthenticated admin & operational routes are blocked with 401.
      const unauthHtml = await studio.app.request("https://oculi.example.com/admin/analytics", {
        headers: { host: "oculi.example.com" },
      });
      expect(unauthHtml.status).toBe(401);
      expect(await unauthHtml.text()).toContain("OCULI · 管理后台验证");

      for (const pathName of ["/api/admin/analytics/summary", "/api/traces"]) {
        const res = await studio.app.request(`https://oculi.example.com${pathName}`, {
          headers: { host: "oculi.example.com" },
        });
        expect(res.status).toBe(401);
      }

      const reloadBlocked = await studio.app.request("https://oculi.example.com/api/sync/reload", {
        method: "POST",
        headers: {
          host: "oculi.example.com",
          origin: "https://oculi.example.com",
          "sec-fetch-site": "same-origin",
        },
      });
      expect(reloadBlocked.status).toBe(401);

      // Wrong admin key on /admin/login -> 401
      const wrongLogin = await studio.app.request("https://oculi.example.com/admin/login", {
        method: "POST",
        headers: {
          host: "oculi.example.com",
          origin: "https://oculi.example.com",
          "sec-fetch-site": "same-origin",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "key=wrong-key",
      });
      expect(wrongLogin.status).toBe(401);

      // Valid admin key on /admin/login -> sets HttpOnly SameSite=Strict cookie & redirects 303
      const okLogin = await studio.app.request("https://oculi.example.com/admin/login", {
        method: "POST",
        headers: {
          host: "oculi.example.com",
          origin: "https://oculi.example.com",
          "sec-fetch-site": "same-origin",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: `key=${encodeURIComponent(ADMIN_KEY)}`,
      });
      expect(okLogin.status).toBe(303);
      expect(okLogin.headers.get("location")).toBe("/admin/analytics");
      const setCookieHeader = okLogin.headers.get("set-cookie") ?? "";
      expect(setCookieHeader).toContain("oculi_studio_admin=");
      expect(setCookieHeader).toContain("HttpOnly");
      expect(setCookieHeader).toContain("SameSite=Strict");

      const cookiePair = setCookieHeader.split(";")[0]!;
      const authedDashboard = await studio.app.request("https://oculi.example.com/admin/analytics", {
        headers: { host: "oculi.example.com", cookie: cookiePair },
      });
      expect(authedDashboard.status).toBe(200);
      expect(await authedDashboard.text()).toContain("OCULI · 网站流量与组件调用后台");

      const authedSummary = await studio.app.request(
        "https://oculi.example.com/api/admin/analytics/summary?range=today",
        { headers: { host: "oculi.example.com", "x-admin-key": ADMIN_KEY } },
      );
      expect(authedSummary.status).toBe(200);
      const summary = (await authedSummary.json()) as { totals: { pv: number; apiCalls: number } };
      expect(summary.totals.pv).toBe(1);
      expect(summary.totals.apiCalls).toBe(1);

      // Logout clears the session cookie.
      const logoutRes = await studio.app.request("https://oculi.example.com/admin/logout", {
        method: "POST",
        headers: {
          host: "oculi.example.com",
          origin: "https://oculi.example.com",
          "sec-fetch-site": "same-origin",
          cookie: cookiePair,
        },
      });
      expect(logoutRes.status).toBe(303);
      expect(logoutRes.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
    } finally {
      studio.analytics.close();
    }
  });

  it("fails closed on admin routes if publicMode is enabled without an adminKey", async () => {
    const studio = createStudioApp({
      publicMode: true,
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
    });
    try {
      const pageRes = await studio.app.request("https://oculi.example.com/admin/analytics", {
        headers: { host: "oculi.example.com" },
      });
      expect(pageRes.status).toBe(403);

      const apiRes = await studio.app.request("https://oculi.example.com/api/admin/analytics/summary", {
        headers: { host: "oculi.example.com" },
      });
      expect(apiRes.status).toBe(403);
    } finally {
      studio.analytics.close();
    }
  });
});
