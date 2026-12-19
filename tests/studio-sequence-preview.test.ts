import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const targets = [
  "aceternity/hero-parallax", "aceternity/sticky-scroll-reveal",
  "reactbits/rotatingtext-js-css", "reactbits/rotatingtext-js-tw",
  "spectrumui/board-empty", "spectrumui/cohort-chart",
  "cult-ui/color-picker", "cult-ui/illustration-comment-bubble", "cult-ui/kanban-board",
  "devl/article-cards", "devl/changelog", "devl/facets", "devl/go-no-go",
  "devl/shortcut-sheet", "devl/sparkline-table", "kokonutui/wheel-picker",
  "obsidianui/status-bars", "panelui-web/currency-input", "panelui-web/exchange",
];

describe("Studio native length and slice regressions", () => {
  it.each(targets)("mounts the original %s with a reviewed input contract", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const fixture = getReactPreviewFixture(detail);
    expect(fixture, id).toBeDefined();
    expect(fixture?.exportName, id).toBeTruthy();
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    expect(result.compileError, id).toBeNull();
    expect(result.usedDemo).toBe(false);
    expect(result.usedComponentId).toBe(id);
    expect(result.html).toContain(`FIXTURE_EXPORT = ${JSON.stringify(fixture!.exportName)}`);
    expect(result.html).not.toContain("FIXTURE_PROPS = null;");
    expect(result.html).not.toContain("allow-same-origin");
  });

  it("provides three complete parallax rows with local sample images", () => {
    const detail = catalog.getComponentRecord("aceternity/hero-parallax")!;
    const products = getReactPreviewFixture(detail)?.props?.products as { title: string; link: string; thumbnail: string }[];
    expect(products).toHaveLength(15);
    expect(products.every(p => p.title && p.link && p.thumbnail.startsWith("data:image/"))).toBe(true);
    expect(new Set(products.map(p => p.title)).size).toBe(15);
  });

  it.each(["currency-input", "exchange"])("supplies valid currency identifiers for %s", slug => {
    const detail = catalog.getComponentRecord(`panelui-web/${slug}`)!;
    const props = getReactPreviewFixture(detail)?.props as { currencies: { code: string; name: string }[]; defaultValue: { code?: string; from?: string; to?: string; amount: number } };
    expect(props.currencies.length).toBeGreaterThanOrEqual(2);
    expect(props.currencies.every(c => /^[A-Z]{3}$/.test(c.code) && c.name)).toBe(true);
    const codes = new Set(props.currencies.map(c => c.code));
    expect(Number.isFinite(props.defaultValue.amount)).toBe(true);
    if (slug === "exchange") {
      expect(codes.has(props.defaultValue.from!)).toBe(true);
      expect(codes.has(props.defaultValue.to!)).toBe(true);
      expect(props.defaultValue.from).not.toBe(props.defaultValue.to);
    } else expect(codes.has(props.defaultValue.code!)).toBe(true);
  });
});
