import { describe, expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/index.js";

function extractEmittedTypedProps(html: string): Array<{ name: string; optional: boolean; kind: string }> {
  const match = html.match(/var TYPED_PROPS = (\[[\s\S]*?\]);/);
  expect(match, "Expected compiled preview HTML to emit var TYPED_PROPS").not.toBeNull();
  return JSON.parse(match![1]!) as Array<{ name: string; optional: boolean; kind: string }>;
}

describe("Inline-typed React component preview props & Cult UI CollabAvatar", () => {
  it("extracts inline parameter object types and provides hex color fallback without a named *Props interface", async () => {
    const studio = createStudioApp({ analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      const compiled = await studio.compiler.compileCustomCodePreview({
        code: `
          export function InlineAvatar({
            name,
            color,
            size = 24,
          }: {
            name: string
            color: string
            size?: number
          }) {
            return <div style={{ color }}>{name.trim().slice(0, 2).toUpperCase()}</div>
          }
        `,
        framework: "react",
        title: "Inline Avatar",
      });
      expect(compiled.compileError).toBeNull();
      const props = extractEmittedTypedProps(compiled.html);
      expect(props).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "name", optional: false, kind: "string" }),
          expect.objectContaining({ name: "color", optional: false, kind: "string" }),
          expect.objectContaining({ name: "size", optional: true, kind: "number" }),
        ]),
      );
      expect(compiled.html).toContain("#0070F3");
    } finally {
      studio.analytics.close();
    }
  });

  it("compiles cult-ui/collab-avatar (MOT-CULTUI-0020) and cult-ui/color-picker with required props satisfied", async () => {
    const studio = createStudioApp({ analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      const avatar = studio.catalog.getComponentDetail("cult-ui/collab-avatar", false);
      expect(avatar).not.toBeNull();
      const avatarCompiled = await studio.compiler.compileComponentPreview(avatar!, { embed: true });
      expect(avatarCompiled.compileError).toBeNull();
      expect(avatarCompiled.html).toContain("Jordan Gilliam");
      const avatarProps = extractEmittedTypedProps(avatarCompiled.html);
      expect(avatarProps).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "name", optional: false, kind: "string" }),
          expect.objectContaining({ name: "color", optional: false, kind: "string" }),
        ]),
      );

      const picker = studio.catalog.getComponentDetail("cult-ui/color-picker", false);
      expect(picker).not.toBeNull();
      const pickerCompiled = await studio.compiler.compileComponentPreview(picker!, { embed: true });
      expect(pickerCompiled.compileError).toBeNull();
      const pickerProps = extractEmittedTypedProps(pickerCompiled.html);
      expect(pickerProps).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "color", optional: false, kind: "string" }),
          expect.objectContaining({ name: "onChange", optional: false, kind: "function" }),
        ]),
      );
    } finally {
      studio.analytics.close();
    }
  });

  it("supports code search via q even on read-only DBs without a component_code column while preserving hyphenated slug search", () => {
    const studio = createStudioApp({ analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      // Simulate production read-only catalog.sqlite without component_code column
      (studio.catalog as unknown as { hasCodeColumn: boolean }).hasCodeColumn = false;

      const byCode = studio.catalog.searchComponents({ q: "MOT-CULTUI-0020", galleryView: true });
      expect(byCode.total).toBe(1);
      expect(byCode.items[0]?.id).toBe("cult-ui/collab-avatar");

      const bySlug = studio.catalog.searchComponents({ q: "collab-avatar", galleryView: true });
      expect(bySlug.items.some((item) => item.id === "cult-ui/collab-avatar")).toBe(true);
    } finally {
      studio.analytics.close();
    }
  });

  it("rejects oversized POST /api/preview/custom payloads cleanly", async () => {
    const studio = createStudioApp({ analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      const oversized = await studio.app.request("http://127.0.0.1:3100/api/preview/custom", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3100",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ code: "x".repeat(130_000), framework: "react" }),
      });
      expect(oversized.status).toBe(400);
    } finally {
      studio.analytics.close();
    }
  });

  it("negotiates WebP for hero PNG assets, serves pre-compressed ?all=1 with ETag 304, and deduplicates concurrent preview compiles", async () => {
    const studio = createStudioApp({ publicMode: true, analyticsDbPath: ":memory:", analyticsFlushIntervalMs: 0 });
    try {
      const webpRes = await studio.app.request("http://127.0.0.1:3100/studio-assets/hero/colosseum-facade-mask.png", {
        headers: { accept: "image/avif,image/webp,image/apng,*/*", "sec-fetch-site": "same-origin" },
      });
      expect(webpRes.status).toBe(200);
      expect(webpRes.headers.get("content-type")).toBe("image/webp");
      expect(webpRes.headers.get("vary")).toBe("Accept");
      expect(webpRes.headers.get("cache-control")).toBe("public, max-age=86400");
      expect((await webpRes.arrayBuffer()).byteLength).toBeLessThan(250_000);

      const pngRes = await studio.app.request("http://127.0.0.1:3100/studio-assets/hero/colosseum-facade-mask.png", {
        headers: { accept: "image/png", "sec-fetch-site": "same-origin" },
      });
      expect(pngRes.status).toBe(200);
      expect(pngRes.headers.get("content-type")).toBe("image/png");

      const allGzip = await studio.app.request("http://127.0.0.1:3100/api/v1/components?all=1", {
        headers: { "accept-encoding": "gzip" },
      });
      expect(allGzip.status).toBe(200);
      expect(allGzip.headers.get("content-encoding")).toBe("gzip");
      expect(allGzip.headers.get("access-control-allow-origin")).toBe("*");
      const etag = allGzip.headers.get("etag");
      expect(etag).toBeTruthy();

      const notMod = await studio.app.request("http://127.0.0.1:3100/api/v1/components?all=1", {
        headers: { "if-none-match": etag! },
      });
      expect(notMod.status).toBe(304);

      // Concurrent cold preview compiles for the same component share one build without errors
      const target = studio.catalog.getComponentDetail("cult-ui/collab-avatar", false)!;
      const results = await Promise.all(
        Array.from({ length: 6 }, () => studio.compiler.compileComponentPreview(target, { embed: true })),
      );
      for (const r of results) {
        expect(r.compileError).toBeNull();
        expect(r.html).toContain("Jordan Gilliam");
      }
    } finally {
      studio.analytics.close();
    }
  });
});
