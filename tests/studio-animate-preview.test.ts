import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const icons = [
  "animate-ui/icons-lucide-accessibility",
  "animate-ui/icons-hugeicons-accessibility",
  "animate-ui/icons-lucide-refresh-ccw",
  "animate-ui/icons-hugeicons-panel-top-open",
];
const backgrounds = [
  "animate-ui/backgrounds-bubble",
  "animate-ui/backgrounds-fireworks",
  "animate-ui/backgrounds-gradient",
  "animate-ui/backgrounds-gravity-stars",
];

describe("Studio original Animate UI previews", () => {
  it.each(icons)("opts into native hover animation for %s", (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.props?.animateOnHover).toBe(true);
    expect(fixture?.props?.size).toBeGreaterThan(0);
    expect(fixture?.props?.animate).toBeUndefined();
    expect(fixture?.render).toBeUndefined();
  });

  it.each(backgrounds)("provides a measured parent surface for %s", (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.render).toContain("height:");
    expect(fixture?.render).toContain("dvh");
    expect(fixture?.render).toContain("<Component {...props} />");
    expect(fixture?.props?.children).toBeUndefined();
  });

  it.each([...icons, ...backgrounds])("preserves the raw component and sandbox for %s", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      if (icons.includes(id)) expect(result.html).toMatch(/"animateOnHover"\s*:\s*true/);
      else expect(result.html).toContain("function PreviewFixture(");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("does not match foreign sources, mismatched IDs or unrelated components", () => {
    for (const id of [icons[0]!, backgrounds[0]!]) {
      const detail = catalog.getComponentDetail(id, false)!;
      expect(getReactPreviewFixture({ ...detail, sourceId: "unrelated" })).toBeUndefined();
      expect(getReactPreviewFixture({ ...detail, id: `unrelated/${detail.slug}` })).toBeUndefined();
      expect(getReactPreviewFixture({ ...detail, slug: "unrelated" })).toBeUndefined();
    }
    const button = catalog.getComponentDetail("animate-ui/buttons-flip", false)!;
    expect(button).toBeTruthy();
    expect(getReactPreviewFixture(button)).toBeUndefined();
    const aurora = catalog.getComponentDetail("reactbits/aurora-ts-css", false)!;
    expect(getReactPreviewFixture(aurora)?.props?.animateOnHover).toBeUndefined();
    expect(getReactPreviewFixture(aurora)?.render).toContain("clamp(240px, 72dvh, 640px)");
  });
});
