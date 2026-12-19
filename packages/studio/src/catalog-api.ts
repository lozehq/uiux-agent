/**
 * Open Component Catalog & Complete Source Code API (`/api/v1/*`) for OCULI Studio.
 *
 * Endpoints:
 * - `GET  /api/v1/tags`                         — All tags, categories (with code prefixes), sources, frameworks
 * - `GET  /api/v1/components`                   — Full component directory (`all=1` or cursor pagination, tag/code/FTS filters)
 * - `GET  /api/v1/components/:codeOrId`         — Component metadata by unique code (`BTN-SHADCN-0001`) or ID
 * - `GET  /api/v1/components/:sourceId/:slug`   — Component metadata by `sourceId/slug`
 * - `GET  /api/v1/components/:codeOrId/code`    — Complete runnable code package by code or ID
 * - `GET  /api/v1/components/:sourceId/:slug/code` — Complete runnable code package by `sourceId/slug`
 * - `POST /api/v1/components/code/batch`        — Batch fetch complete runnable code packages (1..50 codes/IDs)
 */

import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { extractClientIp } from "./analytics-middleware.js";
import { CATEGORY_LABELS, type StyleCatalogStore, type StyleComponentRecord } from "./catalog.js";
import type { CompleteComponentCodeBundle } from "./component-codes.js";

export interface CatalogV1RouteOptions {
  /** Trust reverse-proxy IP headers for generous `?all=1` flood protection. */
  trustProxy?: boolean;
  /** Optional callback fired whenever component source code is served via `/api/v1/components/*`. */
  onCodeServed?: (codes: string[], c: Context) => void;
}

const BatchCodeRequestSchema = z.object({
  codes: z.array(z.string().trim().min(1)).min(1).max(50),
  includeDemo: z.boolean().optional(),
  includeDeps: z.boolean().optional(),
});

function parseBoolParam(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) return defaultValue;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes") return true;
  if (v === "0" || v === "false" || v === "no") return false;
  return defaultValue;
}

function parseTagQuery(single: string | undefined, multi: string[] | undefined): string[] {
  const rawList = multi && multi.length > 0 ? multi : single ? [single] : [];
  const out: string[] = [];
  for (const entry of rawList) {
    for (const part of entry.split(",")) {
      const trimmed = part.trim();
      if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    }
  }
  return out;
}

function formatComponentMetadata(rec: StyleComponentRecord) {
  return {
    code: rec.code,
    id: rec.id,
    title: rec.title,
    description: rec.description,
    category: rec.category,
    categoryLabel: CATEGORY_LABELS[rec.category] ?? rec.category,
    sourceId: rec.sourceId,
    sourceName: rec.sourceName,
    sourceGroup: rec.sourceGroup,
    kind: rec.kind,
    registryType: rec.registryType,
    framework: rec.framework,
    tags: rec.tags,
    dependencies: rec.dependencies,
    registryDependencies: rec.registryDependencies,
    files: rec.files,
    hasDemo: Boolean(rec.demoId || rec.kind === "example" || rec.kind === "block"),
    demoId: rec.demoId,
    homepage: rec.homepage,
    ...(rec.sourceUrl ? { sourceUrl: rec.sourceUrl } : {}),
    sourceOnly: Boolean(rec.sourceOnly),
    license: rec.license,
    fileCount: rec.fileCount,
    totalBytes: rec.totalBytes,
    contentHash: rec.contentHash,
    pulledAt: rec.pulledAt,
    codeUrl: `/api/v1/components/${encodeURIComponent(rec.code)}/code`,
    previewUrl: rec.sourceOnly ? null : `/preview/${rec.sourceId}/${rec.slug}`,
  };
}

export function registerCatalogV1Routes(
  app: Hono,
  catalog: StyleCatalogStore,
  options: CatalogV1RouteOptions = {},
): void {
  const trustProxy = Boolean(options.trustProxy);
  let cachedTags: { total: number; json: string } | null = null;
  let cachedAllIndex: { total: number; jsonBuf: Buffer; gzipBuf: Buffer; etag: string } | null = null;
  const allDumpRateWindow = new Map<string, { count: number; resetAt: number }>();
  const batchRateWindow = new Map<string, { count: number; resetAt: number }>();
  const singleCodeRateWindow = new Map<string, { count: number; resetAt: number }>();
  const checkSingleCodeLimit = (c: { req: { header: (n: string) => string | undefined }; header: (k: string, v: string) => void }): boolean => {
    const ip = extractClientIp(c as never, trustProxy);
    const now = Date.now();
    const bucket = singleCodeRateWindow.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      if (singleCodeRateWindow.size >= 4096) singleCodeRateWindow.clear();
      singleCodeRateWindow.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (bucket.count >= 120) {
      c.header("Retry-After", "30");
      return false;
    }
    bucket.count++;
    return true;
  };
  let activeBatchJobs = 0;
  const maxConcurrentBatchJobs = 2;
  const batchWaiters: Array<() => void> = [];
  const runBoundedBatch = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (activeBatchJobs >= maxConcurrentBatchJobs) {
      await new Promise<void>((resolve) => {
        batchWaiters.push(resolve);
      });
    }
    activeBatchJobs++;
    try {
      return await fn();
    } finally {
      activeBatchJobs--;
      const next = batchWaiters.shift();
      if (next) next();
    }
  };

  // 1. Complete tag, category prefix, source code, and framework directory (cached in memory)
  app.get("/api/v1/tags", (c) => {
    const currentTotal = catalog.getOverview().totalComponents;
    if (!cachedTags || cachedTags.total !== currentTotal) {
      cachedTags = { total: currentTotal, json: JSON.stringify(catalog.getTagCatalog()) };
    }
    return new Response(cachedTags.json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  });

  // 2. Full component listing (`all=1` returns all matching components; otherwise cursor/offset paginated)
  app.get("/api/v1/components", (c) => {
    const all = parseBoolParam(c.req.query("all"), false);
    const limitRaw = Number(c.req.query("limit") ?? 50);
    const cursorRaw = c.req.query("cursor");
    const offsetRaw = Number(cursorRaw !== undefined ? cursorRaw : (c.req.query("offset") ?? 0));
    const tags = parseTagQuery(c.req.query("tag"), c.req.queries("tag"));
    const tagMode = c.req.query("tagMode") === "any" ? "any" : "all";
    const q = c.req.query("q") || undefined;
    const code = c.req.query("code") || undefined;
    const source = c.req.query("source") || undefined;
    const category = c.req.query("category") || undefined;
    const kind = c.req.query("kind") || undefined;
    const framework = c.req.query("framework") || undefined;
    const hasDemo = parseBoolParam(c.req.query("hasDemo"), false);
    const webOnly = parseBoolParam(c.req.query("webOnly"), false);
    const includeSupport = parseBoolParam(c.req.query("includeSupport"), true);

    // Fast pre-compressed cache path for unfiltered `?all=1` full catalog dump
    const isUnfilteredAll =
      all &&
      !q &&
      !code &&
      tags.length === 0 &&
      !source &&
      !category &&
      !kind &&
      !framework &&
      !hasDemo &&
      !webOnly &&
      includeSupport;

    if (isUnfilteredAll) {
      // Generous flood guard (60 full dumps / min / IP) — never blocks humans or normal agents
      const ip = extractClientIp(c, trustProxy);
      const now = Date.now();
      const bucket = allDumpRateWindow.get(ip);
      if (!bucket || now >= bucket.resetAt) {
        if (allDumpRateWindow.size >= 4096) allDumpRateWindow.clear();
        allDumpRateWindow.set(ip, { count: 1, resetAt: now + 60_000 });
      } else if (bucket.count >= 60) {
        c.header("Retry-After", "60");
        return c.json(
          { error: "rate_limited", message: "Full catalog (?all=1) limit is 60 req/min per IP; use cursor pagination for higher volume." },
          429,
        );
      } else {
        bucket.count++;
      }

      const currentTotal = catalog.getOverview().totalComponents;
      if (!cachedAllIndex || cachedAllIndex.total !== currentTotal) {
        const result = catalog.listComponentIndex({ all: true, includeSupport: true });
        const jsonBuf = Buffer.from(JSON.stringify(result), "utf8");
        const gzipBuf = gzipSync(jsonBuf, { level: 6 });
        const etag = `"oculi-all-${currentTotal}-${createHash("sha1").update(jsonBuf).digest("hex").slice(0, 10)}"`;
        cachedAllIndex = { total: currentTotal, jsonBuf, gzipBuf, etag };
      }

      if (c.req.header("if-none-match") === cachedAllIndex.etag) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: cachedAllIndex.etag,
            "Cache-Control": "public, max-age=600",
          },
        });
      }

      const acceptsGzip = (c.req.header("accept-encoding") ?? "").includes("gzip");
      if (acceptsGzip) {
        return new Response(new Uint8Array(cachedAllIndex.gzipBuf), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Encoding": "gzip",
            Vary: "Accept-Encoding",
            ETag: cachedAllIndex.etag,
            "Cache-Control": "public, max-age=600",
          },
        });
      }
      return new Response(new Uint8Array(cachedAllIndex.jsonBuf), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Vary: "Accept-Encoding",
          ETag: cachedAllIndex.etag,
          "Cache-Control": "public, max-age=600",
        },
      });
    }

    const result = catalog.listComponentIndex({
      q,
      code,
      tag: tags.length > 0 ? tags : undefined,
      tagMode,
      source,
      category,
      kind,
      framework,
      hasDemo,
      webOnly,
      includeSupport,
      all,
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
    });

    return c.json(result);
  });

  // 3. Batch fetch complete runnable component code packages by codes or IDs
  app.post("/api/v1/components/code/batch", async (c) => {
    // Generous bulk guard (20 batch calls/min/IP = up to 1,000 components/min) prevents full-site
    // mirror scripts from starving normal visitors while leaving legitimate developers unrestricted.
    const ip = extractClientIp(c, trustProxy);
    const now = Date.now();
    const bucket = batchRateWindow.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      if (batchRateWindow.size >= 4096) batchRateWindow.clear();
      batchRateWindow.set(ip, { count: 1, resetAt: now + 60_000 });
    } else if (bucket.count >= 20) {
      c.header("Retry-After", "30");
      return c.json(
        {
          error: "rate_limited",
          message: "Batch code limit is 20 batch requests/min per IP (up to 1,000 components/min). Please pace bulk downloads.",
        },
        429,
      );
    } else {
      bucket.count++;
    }

    const body = await c.req.json().catch(() => null);
    const parsed = BatchCodeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "validation_error",
          message: "Provide 1 to 50 component codes or IDs in `codes`.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { codes, includeDemo = true, includeDeps = true } = parsed.data;
    const uniqueRefs = [...new Set(codes)];

    const MAX_BATCH_BYTES = 12 * 1024 * 1024;
    const { items, missing, deferred } = await runBoundedBatch(async () => {
      const foundItems: CompleteComponentCodeBundle[] = [];
      const notFound: string[] = [];
      const overflow: string[] = [];
      let totalBatchBytes = 0;
      for (let idx = 0; idx < uniqueRefs.length; idx++) {
        const ref = uniqueRefs[idx]!;
        if (foundItems.length > 0 && totalBatchBytes >= MAX_BATCH_BYTES) {
          overflow.push(ref);
          continue;
        }
        const bundle = catalog.getCompleteComponentCode(ref, { includeDemo, includeDeps });
        if (bundle) {
          foundItems.push(bundle);
          totalBatchBytes += bundle.totalBytes;
        } else {
          notFound.push(ref);
        }
        // Yield after every component so large multi-file components never starve `/`, `/health`, or live previews.
        if (idx + 1 < uniqueRefs.length) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
      return { items: foundItems, missing: notFound, deferred: overflow };
    });

    if (items.length > 0) {
      options.onCodeServed?.(items.map((item) => item.code), c);
    }

    return c.json({
      requested: uniqueRefs.length,
      found: items.length,
      missing,
      ...(deferred.length > 0 ? { deferred } : {}),
      items,
    });
  });

  // 4. Complete runnable component code by unique code (e.g. BTN-SHADCN-0001) or encoded ID
  app.get("/api/v1/components/:codeOrId/code", (c) => {
    if (!checkSingleCodeLimit(c)) {
      return c.json(
        { error: "rate_limited", message: "Component code endpoint limit is 120 req/min per IP; use /code/batch for paced bulk reads." },
        429,
      );
    }
    const ref = c.req.param("codeOrId");
    const includeDemo = parseBoolParam(c.req.query("includeDemo"), true);
    const includeDeps = parseBoolParam(c.req.query("includeDeps"), true);
    const bundle = catalog.getCompleteComponentCode(ref, { includeDemo, includeDeps });
    if (!bundle) {
      return c.json({ error: "component_not_found", ref }, 404);
    }
    options.onCodeServed?.([bundle.code], c);
    return c.json(bundle);
  });

  // 5. Complete runnable component code by `sourceId/slug`
  app.get("/api/v1/components/:sourceId/:slug/code", (c) => {
    if (!checkSingleCodeLimit(c)) {
      return c.json(
        { error: "rate_limited", message: "Component code endpoint limit is 120 req/min per IP; use /code/batch for paced bulk reads." },
        429,
      );
    }
    const ref = `${c.req.param("sourceId")}/${c.req.param("slug")}`;
    const includeDemo = parseBoolParam(c.req.query("includeDemo"), true);
    const includeDeps = parseBoolParam(c.req.query("includeDeps"), true);
    const bundle = catalog.getCompleteComponentCode(ref, { includeDemo, includeDeps });
    if (!bundle) {
      return c.json({ error: "component_not_found", ref }, 404);
    }
    options.onCodeServed?.([bundle.code], c);
    return c.json(bundle);
  });

  // 6. Component metadata by unique code or encoded ID
  app.get("/api/v1/components/:codeOrId", (c) => {
    const ref = c.req.param("codeOrId");
    const rec = catalog.resolveComponentRecord(ref);
    if (!rec) {
      return c.json({ error: "component_not_found", ref }, 404);
    }
    return c.json(formatComponentMetadata(rec));
  });

  // 7. Component metadata by `sourceId/slug`
  app.get("/api/v1/components/:sourceId/:slug", (c) => {
    const ref = `${c.req.param("sourceId")}/${c.req.param("slug")}`;
    const rec = catalog.resolveComponentRecord(ref);
    if (!rec) {
      return c.json({ error: "component_not_found", ref }, 404);
    }
    return c.json(formatComponentMetadata(rec));
  });
}
