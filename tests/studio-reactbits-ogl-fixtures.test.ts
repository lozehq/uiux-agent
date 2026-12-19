import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const families = ["evileye", "ditherveil", "flexcarousel", "rippledistortion"];
const targets = families.flatMap(family =>
  ["js-css", "js-tw", "ts-css", "ts-tw"].map(format => ({
    family, id: `reactbits/${family}-${format}`,
  })),
);

describe("Studio original React Bits OGL preview hosts", () => {
  it.each(targets)("supplies usable dimensions and native texture inputs for $id", async ({family, id}) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    const fixture = getReactPreviewFixture(detail);
    expect(fixture, id).toBeDefined();
    expect(fixture?.render).toContain("<Component");
    expect(fixture?.render).toContain("height:");
    expect(fixture?.render).toContain("dvh");

    if (family === "flexcarousel") {
      const items = fixture?.props?.items as Array<{src: string; alt: string; title: string}>;
      expect(items.length).toBeGreaterThanOrEqual(4);
      expect(new Set(items.map(item => item.src)).size).toBeGreaterThanOrEqual(4);
      for (const item of items) {
        expect(item.src).toMatch(/^data:image\//);
        expect(item.alt).toBeTruthy();
        expect(item.title).toBeTruthy();
      }
    }
    if (family === "ditherveil" || family === "rippledistortion") {
      expect(fixture?.props?.src).toMatch(/^data:image\//);
    }

    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("function PreviewFixture(");
      expect(result.html).toContain("/vendor/ogl.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      expect(result.html).not.toContain('data-preview-status="compile-error"');
    }

    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
    expect(getReactPreviewFixture({
      ...detail, sourceId: "unrelated", id: `unrelated/${detail.slug}`,
    })).toBeUndefined();
    expect(getReactPreviewFixture({
      ...detail, sourceUrl: "https://example.invalid/incorrect-registry.json",
    })).toBeUndefined();
  });

  it("does not replace unrelated React Bits preview fixtures", () => {
    const detail = catalog.getComponentDetail("reactbits/aurora-ts-css", false)!;
    expect(detail).toBeTruthy();
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.render).toContain("clamp(240px, 72dvh, 640px)");
    expect(fixture?.props?.items).toBeUndefined();
  });
});
