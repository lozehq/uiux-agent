import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";
import { adaptWatermelonAssets } from "../packages/studio/src/preview-watermelon-assets.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

describe("Studio authored icon preview states", () => {
  it.each(["input", "textarea"])("uses the native Board UI %s information state", slug => {
    const detail = catalog.getComponentDetail(`boardui/${slug}`, false)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.props?.tooltip).toBe(true);
    expect(fixture?.props?.label).toBeTruthy();
    expect(getReactPreviewFixture({ ...detail, sourceId: "unrelated", id: `unrelated/${slug}` })).toBeUndefined();
  });

  it("supplies the missing Watermelon avatar asset only in the reviewed virtual module", async () => {
    const detail = catalog.getComponentDetail("watermelon/avatar-01", false)!;
    const original = detail.sourceFiles.map(file => file.content);
    expect(original.some(code => code.includes('src="/ali.jpg"'))).toBe(true);
    const preview = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true, useLocalTailwind: true });
    expect(preview.compileError).toBeNull();
    expect(preview.usedComponentId).toBe(detail.id);
    expect(preview.html).not.toContain('"/ali.jpg"');
    expect(preview.html).toContain("data:image/svg+xml,");
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
    const code = '<AvatarImage src="/ali.jpg" alt="Sample" />';
    expect(adaptWatermelonAssets("/custom/avatar-01.tsx", code)).toBe(code);
    expect(adaptWatermelonAssets("/vault/watermelon/another/avatar.tsx", code)).toBe(code);
  });
});
