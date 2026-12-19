import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const families = ["accordiongallery", "depthcarousel", "imagetrail", "morphslider", "maskedheading", "staggeredmenu"];
const targets = families.flatMap(family => ["js-css", "js-tw", "ts-css", "ts-tw"].map(format => ({
  family, id: `reactbits/${family}-${format}`,
})));

describe("Studio original GSAP preview inputs", () => {
  it.each(targets)("supplies local native inputs for $id", async ({ family, id }) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const before = detail.sourceFiles.map(file => file.content);
    const fixture = getReactPreviewFixture(detail);
    expect(fixture, id).toBeDefined();
    if (family === "maskedheading") expect(fixture?.props?.src).toMatch(/^data:image\//);
    else if (family === "staggeredmenu") expect(fixture?.props?.logoUrl).toMatch(/^data:image\//);
    else {
      const items = fixture?.props?.items as Array<string | { image: string }>;
      expect(items.length).toBeGreaterThanOrEqual(3);
      for (const item of items) expect(typeof item === "string" ? item : item.image).toMatch(/^data:image\//);
    }
    if (family === "accordiongallery") {
      expect(fixture?.render).toContain("overflow-auto");
      expect(fixture?.render).toContain("dvh");
    }
    if (["imagetrail", "morphslider", "depthcarousel", "staggeredmenu"].includes(family)) {
      expect(fixture?.render).toContain("height:");
      expect(fixture?.render).toContain("dvh");
    }
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true, useLocalTailwind: true });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).not.toMatch(/\/vendor\/npm-v5\/(?:gsap|@gsap\/react)/);
    expect(detail.sourceFiles.map(file => file.content)).toEqual(before);
    expect(getReactPreviewFixture({ ...detail, sourceId: "unrelated", id: `unrelated/${detail.slug}` })).toBeUndefined();
  });

  it("supplies intrinsic image sizes to the original draggable marquee", () => {
    const detail = catalog.getComponentDetail("obsidianui/draggable-marquee", false)!;
    const fixture = getReactPreviewFixture(detail);
    const items = fixture?.props?.items as Array<{ src: string; width: number; height: number }>;
    expect(items.length).toBeGreaterThanOrEqual(3);
    for (const item of items) {
      expect(item.src).toMatch(/^data:image\//);
      expect(item.width).toBeGreaterThan(0);
      expect(item.height).toBeGreaterThan(0);
    }
    expect(fixture?.props?.speed).toBeUndefined();
  });

  it("uses local project images and native contained hover mode", () => {
    const detail = catalog.getComponentDetail("obsidianui/hover-img", false)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.props?.isContained).toBe(true);
    expect(fixture?.props?.compact).toBe(true);
    const projects = fixture?.props?.projects as Array<{ imageSrc: string; title: string }>;
    expect(projects.length).toBeGreaterThanOrEqual(3);
    for (const project of projects) {
      expect(project.imageSrc).toMatch(/^data:image\//);
      expect(project.title).toBeTruthy();
    }
  });
});
