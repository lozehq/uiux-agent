import { timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

/**
 * Access & boundary protection for OCULI Studio.
 *
 * Supports two explicit operating modes:
 * 1. Local/Private mode (`publicMode = false`, default):
 *    - Host allowlist (loopback + `STUDIO_ALLOWED_HOSTS`) defeats DNS rebinding.
 *    - Same-origin protection on `/api/*` blocks CSRF & sandboxed-frame reads.
 *    - Optional `STUDIO_ACCESS_TOKEN` protects every non-public route.
 * 2. Public Website mode (`publicMode = true`, `STUDIO_PUBLIC_MODE=1`):
 *    - Website UI (`/`, `/preview/*`, `/studio-assets/*`, `/vendor/*`) and Open
 *      Component API (`/api/v1/*`, `/api/overview`, `/api/components*`, `/api/pulse`)
 *      are directly accessible to public visitors.
 *    - Admin & operational routes (`/admin/*`, `/api/admin/*`, `/traces*`,
 *      `/api/traces*`, `/api/sync/reload`) ALWAYS fail closed unless `adminKey`
 *      (`STUDIO_ADMIN_KEY`) is configured and presented via `x-admin-key`,
 *      `Authorization: Bearer`, or the `HttpOnly` admin session cookie.
 */

export const STUDIO_ACCESS_COOKIE = "uiux_studio_access";
export const STUDIO_ADMIN_COOKIE = "oculi_studio_admin";

export interface StudioSecurityOptions {
  /** Shared secret required for every non-public route when set (private mode). */
  accessToken?: string;
  /** Dedicated secret protecting `/admin/*`, `/api/admin/*`, `/traces*`, `/api/sync/reload`. */
  adminKey?: string;
  /** Enables public website browsing + open `/api/v1/*` while keeping admin routes strictly gated. */
  publicMode?: boolean;
  /** Extra host names (without port) the Studio may be served under. */
  allowedHosts?: string[];
  /** Path prefixes served without `accessToken` in private mode (third-party vendor modules, health). */
  publicPathPrefixes?: string[];
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host);
}

export function isAdminRoutePath(pathname: string): boolean {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/") ||
    pathname === "/traces" ||
    pathname.startsWith("/traces/") ||
    pathname === "/api/traces" ||
    pathname.startsWith("/api/traces/") ||
    pathname === "/api/sync/reload"
  );
}

/** Host name the client addressed, without port. */
function requestHostname(c: Context): string {
  const header = c.req.header("host");
  if (!header) return new URL(c.req.url).hostname;
  const trimmed = header.trim().toLowerCase();
  if (trimmed.startsWith("[")) return trimmed.slice(0, trimmed.indexOf("]") + 1);
  return trimmed.split(":")[0] ?? trimmed;
}

function requestOrigin(c: Context): string {
  const url = new URL(c.req.url);
  const host = c.req.header("host") ?? url.host;
  return `${url.protocol}//${host}`.toLowerCase();
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function bearerToken(c: Context): string | undefined {
  const header = c.req.header("authorization");
  const match = header ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  return match?.[1];
}

function isSecureRequest(c: Context): boolean {
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto) return proto === "https";
  return new URL(c.req.url).protocol === "https:";
}

function renderAdminLoginHtml(errorMessage = ""): string {
  const safeErr = errorMessage
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OCULI · 管理后台验证</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
      background: #f6f4ef; color: #16171a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #141518; color: #f2f1ec; }
      .card { background: #1c1e22 !important; border-color: #2f3239 !important; }
      input { background: #131518 !important; border-color: #363a42 !important; color: #f2f1ec !important; }
      button { background: #f2f1ec !important; color: #141518 !important; }
    }
    .card {
      width: 100%; max-width: 390px; padding: 28px; border-radius: 14px;
      background: #ffffff; border: 1px solid #e2dfd7; box-shadow: 0 18px 44px rgb(0 0 0 / 8%);
    }
    .kicker { font: 600 10px/1.2 ui-monospace, SFMono-Regular, Consolas, monospace; letter-spacing: .14em; color: #7a7d85; }
    h1 { margin: 10px 0 6px; font-size: 20px; letter-spacing: -.02em; }
    p { margin: 0 0 18px; font-size: 13px; color: #686b73; line-height: 1.5; }
    label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; }
    input {
      width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #d5d1c7;
      font-size: 13px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      outline: none;
    }
    input:focus { border-color: #16171a; }
    button {
      margin-top: 14px; width: 100%; padding: 10px 14px; border: 0; border-radius: 8px;
      background: #16171a; color: #ffffff; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .err { margin-top: 10px; font-size: 12px; color: #b91c1c; }
  </style>
</head>
<body>
  <form class="card" method="post" action="/admin/login">
    <div class="kicker">OCULI STUDIO · ADMIN</div>
    <h1>管理后台身份验证</h1>
    <p>请输入服务器环境变量 <code>STUDIO_ADMIN_KEY</code> 以查看网站访问流量与组件调用统计。</p>
    <label for="admin-key">管理员密钥</label>
    <input id="admin-key" name="key" type="password" autocomplete="current-password" required placeholder="输入 STUDIO_ADMIN_KEY" />
    <button type="submit">验证并进入后台</button>
    ${safeErr ? `<div class="err" role="alert">${safeErr}</div>` : ""}
  </form>
</body>
</html>`;
}

export function createStudioSecurityMiddleware(options: StudioSecurityOptions = {}): MiddlewareHandler {
  const allowedHosts = new Set((options.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean));
  const accessToken = options.accessToken?.trim() || undefined;
  const adminKey = options.adminKey?.trim() || undefined;
  const publicMode = Boolean(options.publicMode);
  const publicPrefixes = options.publicPathPrefixes ?? [];

  return async (c, next) => {
    const reqPath = c.req.path;
    const isApi = reqPath === "/api" || reqPath.startsWith("/api/") || reqPath === "/mcp";
    const isPublicOpenApi =
      publicMode && (reqPath === "/api/v1" || reqPath.startsWith("/api/v1/") || reqPath === "/mcp");
    const isAdmin = isAdminRoutePath(reqPath);

    // 1. Host allowlist (DNS rebinding guard)
    const hostname = requestHostname(c);
    if (publicMode) {
      if (allowedHosts.size > 0 && !isLoopbackHostname(hostname) && !allowedHosts.has(hostname)) {
        return c.text("Host not allowed", 403);
      }
    } else if (!accessToken && !isLoopbackHostname(hostname) && !allowedHosts.has(hostname)) {
      return c.text("Host not allowed", 403);
    }

    // 2. Admin login / logout routes (POST only, same-origin enforced)
    if (reqPath === "/admin/logout" && c.req.method === "POST") {
      const origin = c.req.header("origin");
      if (origin !== undefined && origin.toLowerCase() !== requestOrigin(c)) {
        return c.text("Cross-origin logout forbidden", 403);
      }
      deleteCookie(c, STUDIO_ADMIN_COOKIE, { path: "/" });
      return c.redirect("/admin/analytics", 303);
    }
    if (reqPath === "/admin/login" && c.req.method === "POST") {
      if (!adminKey) {
        return publicMode
          ? c.text("Admin panel is disabled: STUDIO_ADMIN_KEY is not configured.", 403)
          : c.redirect("/admin/analytics", 303);
      }
      const origin = c.req.header("origin");
      if (origin !== undefined && origin.toLowerCase() !== requestOrigin(c)) {
        return c.text("Cross-origin login forbidden", 403);
      }
      let presented = "";
      const contentType = c.req.header("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
        if (typeof body?.key === "string") presented = body.key.trim();
      } else {
        const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
        if (typeof form.key === "string") presented = form.key.trim();
      }
      if (!presented || !safeEqual(presented, adminKey)) {
        return c.html(renderAdminLoginHtml("管理员密钥不正确，请核对 STUDIO_ADMIN_KEY。"), 401);
      }
      setCookie(c, STUDIO_ADMIN_COOKIE, adminKey, {
        httpOnly: true,
        sameSite: "Strict",
        secure: isSecureRequest(c),
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return c.redirect("/admin/analytics", 303);
    }

    // 3. Dedicated Admin Plane Gate (`/admin/*`, `/api/admin/*`, `/traces*`, `/api/sync/reload`)
    if (isAdmin) {
      if (publicMode && !adminKey) {
        return isApi
          ? c.json({ error: "admin_disabled", message: "STUDIO_ADMIN_KEY must be configured in public mode." }, 403)
          : c.text("Admin panel disabled: set STUDIO_ADMIN_KEY.", 403);
      }
      if (adminKey) {
        const presented =
          c.req.header("x-admin-key")?.trim() ??
          bearerToken(c) ??
          getCookie(c, STUDIO_ADMIN_COOKIE);
        if (!presented || !safeEqual(presented, adminKey)) {
          return isApi
            ? c.json({ error: "admin_key_required" }, 401)
            : c.html(renderAdminLoginHtml(), 401);
        }
      }
    }

    // 4. Same-origin API guard (CSRF & sandboxed-frame reads).
    // In `publicMode`, `/api/v1/*` is explicitly open for cross-origin API consumers.
    if (isApi && !isPublicOpenApi) {
      const fetchSite = c.req.header("sec-fetch-site");
      if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
        return c.json({ error: "cross_origin_forbidden" }, 403);
      }
      const origin = c.req.header("origin");
      if (origin !== undefined && origin.toLowerCase() !== requestOrigin(c)) {
        return c.json({ error: "cross_origin_forbidden" }, 403);
      }
    }

    // In publicMode, enable clean CORS for `/api/v1/*` and `/mcp` open endpoints
    if (isPublicOpenApi) {
      if (c.req.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
            "access-control-allow-headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version",
            "access-control-expose-headers": "Mcp-Session-Id, Mcp-Protocol-Version",
          },
        });
      }
      await next();
      c.res.headers.set("access-control-allow-origin", "*");
      if (reqPath === "/mcp") {
        c.res.headers.set("access-control-expose-headers", "Mcp-Session-Id, Mcp-Protocol-Version");
      }
      return;
    }

    // 5. Optional private-mode access token (`publicMode` skips this for public routes;
    //    admin routes already authenticated by `adminKey` do not require `accessToken`).
    if (!publicMode && accessToken && !(isAdmin && adminKey) && !publicPrefixes.some((prefix) => reqPath === prefix || reqPath.startsWith(prefix))) {
      const queryToken = c.req.query("token");
      if (reqPath === "/" && c.req.method === "GET" && queryToken !== undefined) {
        if (!safeEqual(queryToken, accessToken)) return c.text("Invalid Studio access token", 401);
        setCookie(c, STUDIO_ACCESS_COOKIE, accessToken, {
          httpOnly: true,
          sameSite: "Strict",
          secure: isSecureRequest(c),
          path: "/",
        });
        return c.redirect("/", 303);
      }
      const presented = bearerToken(c) ?? getCookie(c, STUDIO_ACCESS_COOKIE);
      if (!presented || !safeEqual(presented, accessToken)) {
        return isApi
          ? c.json({ error: "studio_access_token_required" }, 401)
          : c.text("Studio access token required: open /?token=<STUDIO_ACCESS_TOKEN> once in this browser.", 401);
      }
    }

    await next();
  };
}
