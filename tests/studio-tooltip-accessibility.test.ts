import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

describe("Studio CossUI tooltip accessibility", () => {
  it("associates the original tooltip popup with its native trigger", () => {
    const detail = catalog.getComponentDetail("cossui/tooltip", false)!;
    const fixture = getReactPreviewFixture(detail)!;
    expect(fixture.exportName).toBe("Tooltip");
    const jsx = `${fixture.setup ?? ""} ${fixture.render ?? ""}`;
    expect(jsx).toContain("TargetMod.TooltipProvider");
    expect(jsx).toContain("TargetMod.TooltipTrigger");
    expect(jsx).toContain("TargetMod.TooltipPopup");
    expect(jsx).toContain('role="tooltip"');
    expect(jsx).toContain("aria-describedby");
    expect(jsx).toContain("React.useId()");
    expect(jsx).not.toMatch(/document\\.addEventListener|window\\.addEventListener|dangerouslySetInnerHTML/);
  });

  it.each([true, false])("keeps the raw tooltip and offline runtime, embed=%s", async embed => {
    const detail = catalog.getComponentDetail("cossui/tooltip", false)!;
    const original = detail.sourceFiles.map(file => file.content);
    const result = await compiler.compileComponentPreview(detail, {
      embed, mode: "raw", useLocalTailwind: true,
    });
    expect(result.compileError).toBeNull();
    expect(result.usedComponentId).toBe("cossui/tooltip");
    expect(result.usedDemo).toBe(false);
    expect(result.html).toContain("/vendor/base-ui-tooltip.mjs");
    expect(result.html).toContain("aria-describedby");
    expect(result.html).not.toContain("/vendor/npm-v5/");
    expect(result.html).not.toContain("allow-same-origin");
    expect(result.html).not.toContain("allow-forms");
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("does not attach this adapter to other tooltip implementations", () => {
    const detail = catalog.getComponentDetail("cossui/tooltip", false)!;
    const fixture = getReactPreviewFixture({
      ...detail, id: "unrelated/tooltip", sourceId: "unrelated",
    });
    expect(fixture).toBeUndefined();
  });
});
