import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { z } from "zod";
import { listTraceDirectory, readTraceFile } from "@uiux-agent/composer";
import { StyleCatalogStore } from "./catalog.js";
import { registerCatalogV1Routes } from "./catalog-api.js";
import { registerMcpRoutes } from "./mcp-endpoint.js";
import { StudioAnalyticsStore } from "./analytics-store.js";
import {
  createAnalyticsMiddleware,
  extractClientIp,
  registerAnalyticsPulseRoute,
} from "./analytics-middleware.js";
import { registerAnalyticsAdminRoutes } from "./analytics-view.js";
import { renderTraceDetailHtml, renderTraceListHtml } from "./trace-view.js";
import {
  getComponentPreviewControls,
  LivePreviewCompiler,
} from "./preview-compiler.js";
import { getComponentPreviewThemes } from "./preview-themes.js";
import { renderStudioHtml } from "./studio-ui.js";
import { HERO_ASSET_FILES } from "./studio-opening-hero.js";
import { OPENING_HERO_CLIENT_MODULE } from "./studio-opening-hero-client.js";
import { buildStudioSpotlight } from "./studio-spotlight.js";
import { createStudioSecurityMiddleware } from "./studio-security.js";
import { AESTHETIC_UNIVERSES } from "./themes.js";
import { NPM_PROXY_PREFIX, VendorBundleManager } from "./vendor-bundler.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const HERO_ASSET_SET = new Set<string>(HERO_ASSET_FILES);

const studioAssetCache = new Map<string, Buffer | null>();
function loadStudioAsset(fileName: string): Buffer | null {
  if (studioAssetCache.has(fileName)) return studioAssetCache.get(fileName) ?? null;
  try {
    const buf = readFileSync(resolve(__dirname, "../assets", fileName));
    studioAssetCache.set(fileName, buf);
    return buf;
  } catch {
    studioAssetCache.set(fileName, null);
    return null;
  }
}

export interface StudioAppOptions {
  styleLibDir?: string;
  resolveDir?: string;
  /** SHA-256 of the release-owned vendors.json; omit for development builds. */
  prebuiltVendorDigest?: string;
  /** When set, every page and API requires this token (see studio-security.ts). */
  accessToken?: string;
  /** Dedicated secret protecting `/admin/*`, `/api/admin/*`, `/traces*`, `/api/sync/reload`. */
  adminKey?: string;
  /** Enables public website browsing + open `/api/v1/*` while keeping admin routes gated. */
  publicMode?: boolean;
  /** Trust reverse-proxy headers (`CF-Connecting-IP`, `X-Real-IP`, `X-Forwarded-For`). */
  trustProxy?: boolean;
  /** SQLite file path for website traffic & component usage analytics (`":memory:"` in tests). */
  analyticsDbPath?: string;
  /** Flush interval (ms) for batched analytics writes; `0` flushes synchronously. */
  analyticsFlushIntervalMs?: number;
  /** Extra host names the Studio may be served under, besides loopback. */
  allowedHosts?: string[];
  /** Directory the cloud server writes generation decision traces to. */
  traceDir?: string;
}

const CustomPreviewSchema = z.object({
  code: z.string().min(1).max(120_000),
  css: z.string().max(60_000).optional(),
  framework: z.enum(["react", "vue", "html-css"]).optional(),
  sourceId: z.string().max(64).optional(),
  componentId: z.string().max(240).optional(),
  fileName: z.string().max(255).optional(),
  mode: z.enum(["auto", "demo", "raw"]).optional(),
  title: z.string().max(160).optional(),
  themeId: z.string().max(64).optional(),
  radiusPx: z.number().min(0).max(32).optional(),
  accentOverride: z.string().max(64).optional(),
});

export interface StudioRuntime {
  app: Hono;
  catalog: StyleCatalogStore;
  compiler: LivePreviewCompiler;
  vendors: VendorBundleManager;
  analytics: StudioAnalyticsStore;
  ready: () => Promise<void>;
}

export const STUDIO_PREVIEW_CSP = [
  "sandbox allow-scripts",
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

export function createStudioApp(options: StudioAppOptions = {}): StudioRuntime {
  const defaultStyleLibDir = resolve(__dirname, "../../../style-library");
  const defaultResolveDir = resolve(__dirname, "..");

  const styleLibDir = options.styleLibDir ?? defaultStyleLibDir;
  const resolveDir = options.resolveDir ?? defaultResolveDir;

  const catalog = new StyleCatalogStore(styleLibDir);
  const compiler = new LivePreviewCompiler(catalog);
  const vendors = new VendorBundleManager(styleLibDir, resolveDir, options.prebuiltVendorDigest);
  const isTestEnv = Boolean(process.env.VITEST || process.env.NODE_ENV === "test");
  const analyticsDbPath =
    options.analyticsDbPath ??
    (isTestEnv ? ":memory:" : resolve(__dirname, "../../../data/studio-analytics.sqlite"));
  const analytics = new StudioAnalyticsStore({
    dbPath: analyticsDbPath,
    flushIntervalMs:
      options.analyticsFlushIntervalMs ?? (analyticsDbPath === ":memory:" ? 0 : 2000),
  });
  const trustProxy = Boolean(options.trustProxy);
  const publicMode = Boolean(options.publicMode);
  const hasAdminKey = Boolean(options.adminKey?.trim());

  const app = new Hono();
  app.use(
    "*",
    createStudioSecurityMiddleware({
      ...(options.accessToken ? { accessToken: options.accessToken } : {}),
      ...(options.adminKey ? { adminKey: options.adminKey } : {}),
      ...(publicMode ? { publicMode: true } : {}),
      ...(options.allowedHosts ? { allowedHosts: options.allowedHosts } : {}),
      publicPathPrefixes: ["/health", "/favicon.ico", "/favicon.png", "/vendor/"],
    }),
  );
  app.use("*", createAnalyticsMiddleware(analytics, catalog, { trustProxy }));

  registerAnalyticsPulseRoute(app, analytics, { trustProxy });
  registerAnalyticsAdminRoutes(app, analytics, { publicMode, hasAdminKey });

  const hasLocalTailwind = () => vendors.getAsset("tailwindcss-browser.js") !== null;

  app.get("/health", (c) =>
    c.json({
      ok: true,
      ready: catalog.isReady(),
    }),
  );

  const serveFavicon = () => {
    const buf = loadStudioAsset("oculi-favicon.png");
    if (!buf) return new Response(null, { status: 204 });
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  };
  app.get("/favicon.ico", serveFavicon);
  app.get("/favicon.png", serveFavicon);

  // Generation decision traces written by the cloud server (internal only).
  const traceDir = options.traceDir ?? resolve(__dirname, "../../../data/generation-traces");
  const TraceStatus = z.enum(["running", "succeeded", "failed"]).optional().catch(undefined);
  const traceFilter = (q: (name: string) => string | undefined) => {
    const status = TraceStatus.parse(q("status"));
    const limit = Number(q("limit") ?? 100);
    return {
      limit: Number.isFinite(limit) ? Math.max(1, Math.min(500, Math.trunc(limit))) : 100,
      ...(q("tenantId") ? { tenantId: q("tenantId")! } : {}),
      ...(q("namespace") ? { namespace: q("namespace")! } : {}),
      ...(status ? { status } : {}),
    };
  };
  app.get("/api/traces", (c) => c.json({ traceDir, traces: listTraceDirectory(traceDir, traceFilter((n) => c.req.query(n))) }));
  app.get("/api/traces/:traceId", (c) => {
    const trace = readTraceFile(traceDir, c.req.param("traceId"));
    return trace ? c.json(trace) : c.json({ error: "trace not found" }, 404);
  });
  app.get("/traces", (c) => c.html(renderTraceListHtml(listTraceDirectory(traceDir, traceFilter((n) => c.req.query(n))), traceDir)));
  app.get("/traces/:traceId", (c) => {
    const trace = readTraceFile(traceDir, c.req.param("traceId"));
    return trace ? c.html(renderTraceDetailHtml(trace)) : c.html(renderTraceListHtml([], traceDir), 404);
  });

  // Only the internal Studio uses this fixed compiled feature, never the public catalog.
  let spotlight: Promise<string | null> | undefined;
  app.get("/studio-assets/index-feature.mjs", async (c) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    c.header("X-Content-Type-Options", "nosniff");
    const site = c.req.header("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return c.notFound();
    spotlight ??= buildStudioSpotlight(catalog, styleLibDir).catch(() => null);
    const code = await spotlight;
    if (!code) { spotlight = undefined; return c.notFound(); }
    c.header("Content-Type", "text/javascript; charset=utf-8");
    return c.body(code);
  });

  app.get("/studio-assets/oculi-logo.png", (c) => {
    const site = c.req.header("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return c.notFound();
    const buf = loadStudioAsset("oculi-logo.png");
    if (!buf) return c.notFound();
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": publicMode ? "public, max-age=86400" : "private, max-age=3600",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  app.get("/studio-assets/opening-hero.mjs", (c) => {
    const site = c.req.header("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return c.notFound();
    return new Response(OPENING_HERO_CLIENT_MODULE, {
      status: 200,
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  app.get("/studio-assets/hero/:file", (c) => {
    const site = c.req.header("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return c.notFound();
    const file = c.req.param("file");
    if (!HERO_ASSET_SET.has(file)) return c.notFound();
    const acceptsWebp = (c.req.header("accept") ?? "").includes("image/webp");
    if (acceptsWebp && file.endsWith(".png")) {
      const webpBuf = loadStudioAsset(`hero/${file.slice(0, -4)}.webp`);
      if (webpBuf) {
        return new Response(new Uint8Array(webpBuf), {
          status: 200,
          headers: {
            "Content-Type": "image/webp",
            "Vary": "Accept",
            "Cache-Control": publicMode ? "public, max-age=86400" : "private, max-age=3600",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }
    const buf = loadStudioAsset(`hero/${file}`);
    if (!buf) return c.notFound();
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Vary": "Accept",
        "Cache-Control": publicMode ? "public, max-age=86400" : "private, max-age=3600",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  // Studio Web Workstation UI
  app.get("/", async (c) => {
    await vendors.ensureReady();
    const overview = catalog.getOverview();
    const preferredIds = new Set([
      "reactbits",
      "shadcn",
      "magicui",
      "aceternity",
      "arcui",
      "beui",
      "cult-ui",
      "kokonutui",
      "motion-primitives",
      "uiux-native",
      "originui",
      "spectrumui",
    ]);
    const curatedSources = overview.sources.filter((s) => preferredIds.has(s.id));
    const topSources = (curatedSources.length >= 6 ? curatedSources : overview.sources)
      .slice(0, 10)
      .map((s) => ({ id: s.id, name: s.name, count: s.syncedCount }));
    const html = renderStudioHtml({
      useLocalTailwind: hasLocalTailwind(),
      indexTotals: {
        totalComponents: overview.totalComponents,
        activeSources: overview.activeSources,
        topSources,
      },
    });
    c.header("Content-Security-Policy", "frame-src 'self'");
    return c.html(html);
  });

  // Keep vendor errors readable to opaque preview frames, without caching a failed module.
  const missingVendorHeaders = { "access-control-allow-origin": "*", "cache-control": "no-store" };
  // Disk-cached local proxy for third-party npm ESM modules (jsDelivr primary,
  // automatic singleton React/Motion/Lucide import rewriting, esm.sh fallback)
  const serveCachedNpm = async (c: { req: { url: string }; text: (t: string, s: 404, headers: Record<string, string>) => Response }) => {
    await vendors.ensureReady();
    const rawPathname = new URL(c.req.url).pathname;
    const rawSubpath = rawPathname.replace(/^\/vendor\/npm(?:-[^/]+)?\//, "");
    const asset = await vendors.fetchCachedNpmModule(rawSubpath);
    if (!asset) {
      return c.text(`Upstream npm ESM module unavailable: ${rawSubpath}`, 404, missingVendorHeaders);
    }
    return new Response(asset.code, {
      status: 200,
      headers: {
        "content-type": asset.contentType,
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=3600, must-revalidate",
      },
    });
  };
  app.get(`${NPM_PROXY_PREFIX}*`, (c) => serveCachedNpm(c));
  app.get("/vendor/npm-v4/*", (c) => serveCachedNpm(c));
  app.get("/vendor/npm-v3/*", (c) => serveCachedNpm(c));
  app.get("/vendor/npm/*", (c) => serveCachedNpm(c));

  // Local pre-compiled ESM browser vendor singletons + shared chunks + Tailwind v4 runtime
  app.get("/vendor/:file", async (c) => {
    await vendors.ensureReady();
    const file = c.req.param("file");
    const asset = vendors.getAsset(file);
    if (!asset) {
      return c.text("Vendor bundle not found", 404, missingVendorHeaders);
    }
    const isHashedChunk = file.startsWith("chunk-");
    const isVersioned = Boolean(c.req.query("v"));
    return new Response(asset.code, {
      status: 200,
      headers: {
        "content-type": asset.contentType,
        "access-control-allow-origin": "*",
        "cache-control": isHashedChunk || (publicMode && isVersioned)
          ? "public, max-age=86400, immutable"
          : publicMode
            ? "public, max-age=3600, must-revalidate"
            : "public, max-age=300, must-revalidate",
      },
    });
  });

  // Catalog overview & themes
  app.get("/api/overview", (c) => {
    const overview = catalog.getOverview();
    if (publicMode) c.header("Cache-Control", "public, max-age=120");
    return c.json({
      catalog: overview,
      ...(c.req.query('view') === 'gallery' ? {galleryFacets: catalog.getGalleryFacets()} : {}),
      themes: AESTHETIC_UNIVERSES.map((t) => ({
        id: t.id,
        name: t.name,
        enName: t.enName,
        tagline: t.tagline,
        mode: t.mode,
        swatch: t.swatch,
        defaultRadiusPx: t.defaultRadiusPx,
      })),
    });
  });

  // Open Component Catalog & Complete Source Code API (`/api/v1/*`)
  registerCatalogV1Routes(app, catalog, {
    trustProxy,
    onCodeServed: (codes, c) => {
      const clientIp = extractClientIp(c, trustProxy);
      const userAgent = c.req.header("user-agent") ?? "";
      const host = (c.req.header("host") ?? new URL(c.req.url).host).trim().toLowerCase();
      const referrer = c.req.header("referer") ?? null;
      const utmSource = c.req.query("utm_source") ?? null;
      for (const code of codes) {
        analytics.record({
          eventType: "api_code_fetch",
          path: c.req.path,
          clientIp,
          userAgent,
          host,
          targetCode: code,
          referrer,
          utmSource,
          statusCode: 200,
        });
      }
    },
  });

  // Stateless Streamable HTTP MCP Endpoint (`/mcp`)
  registerMcpRoutes(app, catalog, {
    trustProxy,
    onSearchCall: (_toolName, c) => {
      analytics.record({
        eventType: "api_catalog",
        path: "/mcp",
        clientIp: extractClientIp(c, trustProxy),
        userAgent: c.req.header("user-agent") ?? "mcp-client",
        host: (c.req.header("host") ?? new URL(c.req.url).host).trim().toLowerCase(),
        statusCode: 200,
      });
    },
    onCodeServed: (codes, c) => {
      const clientIp = extractClientIp(c, trustProxy);
      const userAgent = c.req.header("user-agent") ?? "mcp-client";
      const host = (c.req.header("host") ?? new URL(c.req.url).host).trim().toLowerCase();
      for (const code of codes) {
        analytics.record({
          eventType: "api_code_fetch",
          path: "/mcp",
          clientIp,
          userAgent,
          host,
          targetCode: code,
          statusCode: 200,
        });
      }
    },
  });

  // Bilingual FTS5 search + facet filtering
  app.get("/api/components", (c) => {
    const q = c.req.query("q") || undefined;
    const code = c.req.query("code") || undefined;
    const tag = c.req.query("tag") || undefined;
    const tagMode = c.req.query("tagMode") === "any" ? "any" : "all";
    const source = c.req.query("source") || undefined;
    const category = c.req.query("category") || undefined;
    const kind = c.req.query("kind") || undefined;
    const framework = c.req.query("framework") || undefined;
    const hasDemo = c.req.query("hasDemo") === "1" || c.req.query("hasDemo") === "true";
    const limit = Number(c.req.query("limit") || 24);
    const offset = Number(c.req.query("offset") || 0);

    const result = catalog.searchComponents({
      q,
      code,
      tag,
      tagMode,
      source,
      category,
      kind,
      framework,
      hasDemo,
      webOnly: c.req.query("webOnly") === "1",
      galleryView: c.req.query("view") === "gallery",
      limit: Number.isFinite(limit) ? limit : 24,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    return c.json(result);
  });

  // Preserve paired source metadata for API clients; previews use only the selected record.
  app.get("/api/components/:sourceId/:slug", (c) => {
    const sourceId = c.req.param("sourceId");
    const slug = c.req.param("slug");
    const detail = catalog.getComponentDetail(`${sourceId}/${slug}`, true);
    if (!detail) {
      return c.json({ error: "component_not_found" }, 404);
    }
    const dependencyNames = detail.registryDependencies.map((reference) => sourceId === "originui"
      ? /^https:\/\/coss\.com\/origin\/r\/([\w.-]+)\.json$/.exec(reference)?.[1] ?? reference
      : reference);
    const relatedSources = [...new Set(dependencyNames)]
      .filter((name) => /^[\w.-]+$/.test(name))
      .flatMap((name) => {
        const record = catalog.getComponentRecord(`${sourceId}/${name.toLowerCase()}`);
        return record && record.id !== detail.id ? [{ id: record.id, title: record.title }] : [];
      });
    const versions = c.req.query('variants') === '1' ? catalog.getGalleryVersions(detail.id) : [];
    const sourceOnly = Boolean(detail.sourceOnly || versions[0]?.sound);
    return c.json({
      ...detail,
      ...(versions.length ? {versions, sourceOnly} : {}),
      relatedSources,
      previewControls: sourceOnly ? null : getComponentPreviewControls(detail),
      previewThemes: sourceOnly ? null : getComponentPreviewThemes(catalog, detail),
    });
  });

  // Live compiled interactive preview HTML for web components.
  app.get("/preview/:sourceId/:slug", async (c) => {
    const sourceId = c.req.param("sourceId");
    const slug = c.req.param("slug");
    const detail = catalog.getComponentDetail(`${sourceId}/${slug}`, false);
    if (!detail) return c.text("Component not found", 404);

    if (detail.sourceOnly) return c.text("该条目仅提供源码，需在上游运行环境中使用。", 422);
    await vendors.ensureReady();

    const themeId = c.req.query("theme");
    const embed = c.req.query("embed") === "1";

    const compiled = await compiler.compileComponentPreview(detail, {
      themeId,
      embed,
      useLocalTailwind: hasLocalTailwind(),
    });

    return new Response(compiled.html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": STUDIO_PREVIEW_CSP,
        "cache-control": publicMode ? "public, max-age=300" : "private, no-store",
      },
    });
  });

  // Live custom code playground preview (bounded payload + generous per-IP rate cap to protect esbuild under public load)
  const customPreviewWindow = new Map<string, { count: number; resetAt: number }>();
  app.post("/api/preview/custom", async (c) => {
    const clientIp = extractClientIp(c, trustProxy);
    const now = Date.now();
    const bucket = customPreviewWindow.get(clientIp);
    if (!bucket || now >= bucket.resetAt) {
      if (customPreviewWindow.size >= 4096) customPreviewWindow.clear();
      customPreviewWindow.set(clientIp, { count: 1, resetAt: now + 60_000 });
    } else if (bucket.count >= 120) {
      c.header("Retry-After", "60");
      return c.json({ error: "rate_limited", message: "Too many custom preview requests. Try again in 60s." }, 429);
    } else {
      bucket.count++;
    }

    const contentLength = Number(c.req.header("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 200_000) {
      return c.json({ error: "payload_too_large", message: "Custom preview payload exceeds 200KB limit." }, 413);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = CustomPreviewSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "validation_error", issues: parsed.error.issues },
        400,
      );
    }

    const { componentId, ...params } = parsed.data;
    const previewSource = componentId ? catalog.getComponentDetail(componentId, false) : null;
    if (componentId && !previewSource) return c.json({ error: "component_not_found" }, 404);
    if (previewSource?.sourceOnly) return c.json({ error: "source_only_component", componentId }, 422);
    await vendors.ensureReady();
    const compiled = await compiler.compileCustomCodePreview({
      ...params,
      previewSource: previewSource ?? undefined,
      useLocalTailwind: hasLocalTailwind(),
    });
    return c.json(compiled);
  });

  // Reload SQLite catalog after running sync-style-library.mjs
  app.post("/api/sync/reload", (c) => {
    catalog.reload();
    compiler.clearCache();
    return c.json({ ok: true, overview: catalog.getOverview() });
  });

  return {
    app,
    catalog,
    compiler,
    vendors,
    analytics,
    ready: () => vendors.ensureReady(),
  };
}
