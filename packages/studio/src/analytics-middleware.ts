/**
 * Server-side traffic middleware + first-party `/api/pulse` beacon receiver.
 *
 * Dual-channel collection:
 * 1. Server middleware records `/` pageviews, `/preview/*` full views, and `/api/v1/*`
 *    catalog/code calls (100% immune to AdBlockers).
 * 2. First-party `POST /api/pulse` receives `navigator.sendBeacon` payloads for
 *    engagement duration, component inspection, source/code copy, and search events.
 */

import type { Context, Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import type { AnalyticsEventType, StudioAnalyticsStore } from "./analytics-store.js";
import type { StyleCatalogStore } from "./catalog.js";

const PulsePayloadSchema = z.object({
  event: z.enum(["pageview", "engagement", "component_inspect", "code_copy", "search"]),
  path: z.string().max(180).optional(),
  targetCode: z.string().max(64).optional(),
  referrer: z.string().max(300).optional(),
  utmSource: z.string().max(64).optional(),
  durationMs: z.number().min(0).max(3_600_000).optional(),
});

export interface AnalyticsMiddlewareOptions {
  /** Trust reverse-proxy headers (`CF-Connecting-IP`, `X-Real-IP`, `X-Forwarded-For`). */
  trustProxy?: boolean;
}

/** Extracts the visitor IP safely without trusting spoofable headers unless `trustProxy` is enabled. */
export function extractClientIp(c: Context, trustProxy = false): string {
  if (trustProxy) {
    const cf = c.req.header("cf-connecting-ip")?.trim();
    if (cf) return cf.slice(0, 64);
    const realIp = c.req.header("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);
    const xff = c.req.header("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first.slice(0, 64);
    }
  }
  const envIncoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  const remote = envIncoming?.socket?.remoteAddress?.trim();
  return remote || "127.0.0.1";
}

function requestHost(c: Context): string {
  return (c.req.header("host") ?? new URL(c.req.url).host).trim().toLowerCase();
}

export function createAnalyticsMiddleware(
  analytics: StudioAnalyticsStore,
  catalog: StyleCatalogStore,
  options: AnalyticsMiddlewareOptions = {},
): MiddlewareHandler {
  const trustProxy = Boolean(options.trustProxy);

  return async (c, next) => {
    const reqPath = c.req.path;
    const method = c.req.method;

    // Skip static assets, health probes, admin panels, and the pulse beacon itself.
    if (
      reqPath.startsWith("/vendor/") ||
      reqPath.startsWith("/studio-assets/") ||
      reqPath.startsWith("/favicon") ||
      reqPath === "/health" ||
      reqPath === "/api/pulse" ||
      reqPath.startsWith("/admin") ||
      reqPath.startsWith("/api/admin") ||
      reqPath.startsWith("/traces") ||
      reqPath.startsWith("/api/traces")
    ) {
      await next();
      return;
    }

    await next();

    const status = c.res.status;
    if (status >= 400) return;

    const clientIp = extractClientIp(c, trustProxy);
    const userAgent = c.req.header("user-agent") ?? "";
    const host = requestHost(c);
    const referrer = c.req.header("referer") ?? null;
    const utmSource = c.req.query("utm_source") ?? null;

    if (method === "GET" && reqPath === "/") {
      analytics.record({
        eventType: "pageview",
        path: "/",
        clientIp,
        userAgent,
        host,
        referrer,
        utmSource,
        statusCode: status,
      });
      return;
    }

    if (method === "GET" && (reqPath === "/api/v1/components" || reqPath === "/api/v1/tags")) {
      analytics.record({
        eventType: "api_catalog",
        path: reqPath,
        clientIp,
        userAgent,
        host,
        referrer,
        statusCode: status,
      });
      return;
    }

    if (method === "GET" && reqPath.startsWith("/preview/") && c.req.query("embed") !== "1") {
      const rest = reqPath.slice("/preview/".length);
      const rec = catalog.resolveComponentRecord(decodeURIComponent(rest));
      analytics.record({
        eventType: "preview_view",
        path: reqPath,
        targetCode: rec?.code ?? null,
        clientIp,
        userAgent,
        host,
        referrer,
        statusCode: status,
      });
    }
  };
}

export function registerAnalyticsPulseRoute(
  app: Hono,
  analytics: StudioAnalyticsStore,
  options: AnalyticsMiddlewareOptions = {},
): void {
  const trustProxy = Boolean(options.trustProxy);
  // Bounded per-minute rate limit per IP to guard against pulse spam.
  const pulseHits = new Map<string, { windowStart: number; count: number }>();

  app.post("/api/pulse", async (c) => {
    const clientIp = extractClientIp(c, trustProxy);
    const now = Date.now();
    const bucket = pulseHits.get(clientIp);
    if (!bucket || now - bucket.windowStart >= 60_000) {
      pulseHits.set(clientIp, { windowStart: now, count: 1 });
      if (pulseHits.size > 5000) {
        for (const [k, v] of pulseHits.entries()) {
          if (now - v.windowStart >= 60_000) pulseHits.delete(k);
        }
      }
    } else if (bucket.count >= 60) {
      return c.body(null, 429);
    } else {
      bucket.count += 1;
    }

    const rawText = await c.req.text().catch(() => "");
    if (!rawText || rawText.length > 2048) {
      return c.body(null, 400);
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return c.body(null, 400);
    }

    const parsed = PulsePayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      return c.body(null, 400);
    }

    const payload = parsed.data;
    const eventType: AnalyticsEventType = payload.event;
    analytics.record({
      eventType,
      path: payload.path ?? "/",
      targetCode: payload.targetCode ?? null,
      referrer: payload.referrer ?? c.req.header("referer") ?? null,
      utmSource: payload.utmSource ?? null,
      durationMs: payload.durationMs,
      clientIp,
      userAgent: c.req.header("user-agent") ?? "",
      host: requestHost(c),
      statusCode: 200,
    });

    return c.body(null, 204);
  });
}
