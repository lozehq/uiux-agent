import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const targets = [
  ...["shadcn-default", "shadcn-new-york"].map(source => ({ source, version: "2-15-4" })),
  ...["shadcn", ...["aria", "base", "radix"].flatMap(family =>
    styles.map(style => `shadcn-${family}-${style}`))].map(source => ({ source, version: "3-8-0" })),
  ...["hextaui", "obsidianui", "watermelon"].map(source => ({ source, version: "3-11-0" })),
];

describe("Studio original chart container preview assembly", () => {
  it.each(targets)("provides real chart children and matching runtime for $source", async ({source, version}) => {
    const id = `${source}/chart`;
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const before = detail.sourceFiles.map(file => file.content);
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.exportName, id).toBe("ChartContainer");
    const jsx = `${fixture?.setup ?? ""} ${fixture?.render ?? ""}`;
    expect(jsx).toContain("<Component");
    expect(jsx).toContain("config=");
    expect(jsx).toContain("data=");
    expect(jsx).toMatch(/<(?:BarChart|AreaChart|LineChart)\b/);
    expect(jsx).toContain("TargetMod.ChartTooltip");
    expect(jsx).toContain("TargetMod.ChartTooltipContent");
    expect(jsx).not.toMatch(/fetch\(|localStorage|sessionStorage|dangerouslySetInnerHTML/);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedDemo).toBe(false);
      expect(result.usedComponentId).toBe(id);
      expect(result.html).toContain(`/vault/${source}/chart/chart.tsx`);
      expect(result.html).toContain("function PreviewFixture(");
      const runtimes = new Set(result.html.match(/\/vendor\/recharts-[0-9-]+\.mjs/g) ?? []);
      expect([...runtimes], id).toEqual([`/vendor/recharts-${version}.mjs`]);
      expect(result.html).not.toMatch(/\/vendor\/npm-v\d+\/recharts/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(before);
  });

  it("does not apply ChartContainer assembly to a different chart API", () => {
    const detail = catalog.getComponentDetail("intentui/chart", false)!;
    expect(getReactPreviewFixture(detail)?.exportName).not.toBe("ChartContainer");
    expect(getReactPreviewFixture({...detail, id: "unrelated/chart", sourceId: "unrelated"})).toBeUndefined();
  });
});
