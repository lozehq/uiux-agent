import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = new StyleCatalogStore(path.join(root, "style-library"));
const compiler = new LivePreviewCompiler(catalog);
afterAll(() => catalog.reload());
const formats = ["ts-tw", "ts-css", "js-tw", "js-css"] as const;

function suppliedProps(html: string): Record<string, unknown> | null {
  return JSON.parse(/\bFIXTURE_PROPS = (.+);\n/.exec(html)![1]!);
}
function expectLocalImage(src: string) {
  expect(src).toMatch(/^data:image\/svg\+xml,/);
  const svg = decodeURIComponent(src.slice(src.indexOf(",") + 1));
  expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(svg).toMatch(/viewBox="[\d\s]+"/);
  expect(svg).not.toMatch(/<script|<foreignObject|href=|\bonload=/i);
}

describe("Studio native image preview inputs", () => {
  it.each(formats)("gives DomeGallery %s a sized host and image objects the original component accepts", async format => {
    const id = `reactbits/domegallery-${format}`;
    const detail = catalog.getComponentDetail(id, true)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.render, "Parent-filling DomeGallery needs a measured preview host").toBeDefined();
    for (const mode of ["raw", "auto"] as const) {
      const preview = await compiler.compileComponentPreview(detail, { mode, useLocalTailwind: true });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      const props = suppliedProps(preview.html);
      expect(props).not.toBeNull();
      const images = props!.images as Array<{ src: string; alt: string }>;
      expect(images.length).toBeGreaterThan(2);
      expect(new Set(images.map(image => image.src)).size).toBe(images.length);
      for (const image of images) {
        expectLocalImage(image.src);
        expect(image.alt).toMatch(/sample/i);
      }
    }
  });

  it.each(["raw", "auto"] as const)("gives Animated Tooltip real image-bearing sample items in %s mode", async mode => {
    const id = "aceternity/animated-tooltip";
    const detail = catalog.getComponentDetail(id, true)!;
    const preview = await compiler.compileComponentPreview(detail, { mode, useLocalTailwind: true });
    expect(preview.compileError).toBeNull();
    expect(preview.usedComponentId).toBe(id);
    const props = suppliedProps(preview.html);
    expect(props).not.toBeNull();
    const items = props!.items as Array<{ id: number; name: string; designation: string; image: string }>;
    expect(items.length).toBeGreaterThan(1);
    expect(new Set(items.map(item => item.id)).size).toBe(items.length);
    for (const item of items) {
      expect(typeof item.id).toBe("number");
      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(item.designation.trim().length).toBeGreaterThan(0);
      expectLocalImage(item.image);
    }
    expect(getReactPreviewFixture(detail)?.render).toBeDefined();
  });

  it.each(formats)("keeps DomeGallery %s gesture registration in one local runtime", async format => {
    const detail = catalog.getComponentDetail(`reactbits/domegallery-${format}`, true)!;
    for (const mode of ["raw", "auto"] as const) {
      const preview = await compiler.compileComponentPreview(detail, { mode, useLocalTailwind: true });
      expect(preview.compileError).toBeNull();
      expect(preview.html.includes("/vendor/use-gesture-react.mjs")).toBe(true);
      expect(preview.html).not.toMatch(/\/vendor\/npm-[^\s"']*use-gesture/);
    }
  });

  it("retains the image fixtures in bound edited-code previews", async () => {
    for (const id of ["reactbits/domegallery-js-tw", "aceternity/animated-tooltip"]) {
      const detail = catalog.getComponentDetail(id, true)!;
      const source = detail.sourceFiles.find(file => /\.[jt]sx?$/.test(file.fileName))!;
      const preview = await compiler.compileCustomCodePreview({ code: source.content, framework: "react",
        previewSource: detail, fileName: source.fileName, mode: "raw", useLocalTailwind: true });
      expect(preview.compileError).toBeNull();
      expect(suppliedProps(preview.html)).not.toBeNull();
    }
  });

  it("does not use display names to adapt an unrelated component", () => {
    const dome = catalog.getComponentRecord("reactbits/domegallery-js-tw")!;
    expect(getReactPreviewFixture({ ...dome, sourceId: "other", id: "other/domegallery-js-tw" })).toBeUndefined();
    const tooltip = catalog.getComponentRecord("aceternity/animated-tooltip")!;
    expect(getReactPreviewFixture({ ...tooltip, sourceId: "other", id: "other/animated-tooltip" })).toBeUndefined();
  });
});
