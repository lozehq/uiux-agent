import { serve } from "@hono/node-server";
import { createStudioApp } from "./app.js";
import { isLoopbackHostname } from "./studio-security.js";

async function main() {
  const port = Number(process.env.STUDIO_PORT || 3100);
  const host = process.env.STUDIO_HOST || "127.0.0.1";
  const styleLibDir = process.env.UIUX_STYLE_LIBRARY_DIR || undefined;
  const traceDir = process.env.UIUX_TRACE_DIR?.trim() || undefined;
  const prebuiltVendorDigest = process.env.STUDIO_VENDOR_SHA256?.trim();
  const accessToken = process.env.STUDIO_ACCESS_TOKEN?.trim() || undefined;
  const publicMode = /^(1|true|yes)$/i.test(process.env.STUDIO_PUBLIC_MODE?.trim() ?? "");
  const adminKey = process.env.STUDIO_ADMIN_KEY?.trim() || undefined;
  const trustProxy = /^(1|true|yes)$/i.test(process.env.STUDIO_TRUST_PROXY?.trim() ?? "");
  const analyticsDbPath = process.env.STUDIO_ANALYTICS_DB_PATH?.trim() || undefined;
  const allowedHosts = (process.env.STUDIO_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const wildcardHost = host === "0.0.0.0" || host === "::" || host === "[::]";
  if (!wildcardHost && !isLoopbackHostname(host)) allowedHosts.push(host);

  if (publicMode) {
    if (!adminKey || adminKey.length < 16) {
      throw new Error(
        "STUDIO_PUBLIC_MODE=1 requires STUDIO_ADMIN_KEY (>= 16 characters) to protect /admin/*, /traces, and /api/sync/reload.",
      );
    }
  } else if (!isLoopbackHostname(host) && !accessToken) {
    // In private mode, Studio may only listen beyond loopback when an access token protects it.
    throw new Error(
      `STUDIO_HOST=${host} is not a loopback address. Set STUDIO_ACCESS_TOKEN (private mode) or STUDIO_PUBLIC_MODE=1 with STUDIO_ADMIN_KEY (public website mode).`,
    );
  }

  const studio = createStudioApp({
    styleLibDir,
    ...(traceDir ? { traceDir } : {}),
    ...(prebuiltVendorDigest !== undefined ? { prebuiltVendorDigest } : {}),
    ...(accessToken ? { accessToken } : {}),
    ...(adminKey ? { adminKey } : {}),
    ...(publicMode ? { publicMode: true } : {}),
    ...(trustProxy ? { trustProxy: true } : {}),
    ...(analyticsDbPath ? { analyticsDbPath } : {}),
    ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
  });
  console.log(prebuiltVendorDigest !== undefined
    ? "[OCULI Studio] Loading integrity-checked prebuilt vendor bundles..."
    : "[OCULI Studio] Pre-warming local React / Motion / Lucide / Tailwind v4 vendor bundles...");
  const t0 = Date.now();
  await studio.ready();
  if (prebuiltVendorDigest !== undefined) {
    console.log(`[OCULI Studio] Loaded ${studio.vendors.listAssetNames().length} prebuilt vendor assets.`);
  }
  const overview = studio.catalog.getOverview();
  console.log(
    `[OCULI Studio] Ready in ${Date.now() - t0}ms | ${overview.totalComponents.toLocaleString()} components across ${overview.activeSources} libraries (${overview.totalMB} MB)`,
  );

  const shutdown = () => {
    try {
      studio.analytics.close();
    } catch {
      // Best-effort flush on exit.
    }
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  serve(
    {
      fetch: studio.app.fetch,
      hostname: host,
      port,
    },
    (info) => {
      console.log(`[OCULI Studio] Style Library running at http://${host}:${info.port} (${publicMode ? "PUBLIC WEBSITE MODE" : "LOCAL MODE"})`);
      console.log(`[OCULI Studio] Component Catalog & Code API: http://${host}:${info.port}/api/v1/components`);
      console.log(`[OCULI Studio] Stateless Streamable HTTP MCP: http://${host}:${info.port}/mcp`);
      console.log(`[OCULI Studio] Traffic & Usage Analytics: http://${host}:${info.port}/admin/analytics`);
      console.log(`[OCULI Studio] Generation decision traces: http://${host}:${info.port}/traces`);
      if (publicMode) {
        console.log("[OCULI Studio] Public mode active: public catalog & /api/v1/* are open; /admin/*, /traces, and /api/sync/reload require STUDIO_ADMIN_KEY.");
      } else if (accessToken) {
        console.log("[OCULI Studio] Access token required: open /?token=<STUDIO_ACCESS_TOKEN> once in each browser.");
      }
    },
  );
}

main().catch((err) => {
  console.error("[OCULI Studio] Fatal startup error:", err);
  process.exit(1);
});
