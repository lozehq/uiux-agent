import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const sources = ["cossui", "shadcn", "watermelon", "hextaui"];

async function verifyRaw(id: string, embed: boolean) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const original = detail.sourceFiles.map(file => file.content);
  const fixture = getReactPreviewFixture(detail);
  expect(fixture?.render, id).toBeTruthy();
  const result = await compiler.compileComponentPreview(detail, {
    mode: "raw", embed, useLocalTailwind: true,
  });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).toContain("function PreviewFixture(");
  expect(result.html).not.toContain("/vendor/npm-v5/");
  expect(result.html).not.toContain("allow-same-origin");
  expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  return { fixture: fixture!, html: result.html };
}

describe("Studio native alert dialog previews", () => {
  it.each(sources)("assembles the original %s dialog exports", async source => {
    const { fixture } = await verifyRaw(`${source}/alert-dialog`, true);
    expect(fixture.exportName).toBe("AlertDialog");
    const jsx = `${fixture.setup ?? ""} ${fixture.render}`;
    for (const part of ["Trigger", "Content", "Header", "Footer", "Title", "Description"]) {
      expect(jsx).toContain(`TargetMod.AlertDialog${part}`);
    }
    if (source === "cossui") {
      expect(jsx).toContain("TargetMod.AlertDialogClose");
      expect(jsx).not.toContain("TargetMod.AlertDialogCancel");
      expect(jsx).not.toContain("TargetMod.AlertDialogAction");
    } else {
      expect(jsx).toContain("TargetMod.AlertDialogCancel");
      expect(jsx).toContain("TargetMod.AlertDialogAction");
    }
    expect(jsx).toContain("Cancel");
    expect(jsx).toContain("Confirm");
    expect(jsx).toMatch(/defaultOpen|onOpenChange/);
  });

  it.each(sources)("compiles the standalone original %s dialog without a demo", async source => {
    const { html } = await verifyRaw(`${source}/alert-dialog`, false);
    expect(html).toContain(`/vault/${source}/alert-dialog/alert-dialog.tsx`);
    expect(html).toContain("Confirm");
    expect(html).toContain("Cancel");
  });

  it("does not apply an alert-dialog fixture to unrelated sources", () => {
    const detail = catalog.getComponentDetail("shadcn/alert-dialog", false)!;
    expect(getReactPreviewFixture({
      ...detail, id: "unrelated/alert-dialog", sourceId: "unrelated",
    })).toBeUndefined();
  });
});

describe("Studio original Cult UI instructions preview", () => {
  it.each([true, false])("mounts the native instruction controls with local state, embed=%s", async embed => {
    const { fixture, html } = await verifyRaw("cult-ui/ai-instructions", embed);
    expect(fixture.exportName).toBe("Instructions");
    const jsx = `${fixture.setup ?? ""} ${fixture.render}`;
    for (const part of [
      "Trigger", "Content", "Search", "List", "Empty", "Item",
      "Footer", "CreateTrigger", "CreateDialog",
    ]) {
      expect(jsx).toContain(`TargetMod.Instructions${part}`);
    }
    expect(jsx).toContain("React.useState");
    expect(jsx).toContain("onInstructionsChange");
    expect(jsx).toContain("instructions=");
    expect(jsx).toContain(".map(");
    expect(jsx).not.toMatch(/fetch\(|localStorage|sessionStorage/);
    expect(html).toContain("/vault/cult-ui/ai-instructions/ai-instructions.tsx");
    expect(html).toContain("/vendor/cmdk.mjs");
    expect(html).toContain("/vendor/hugeicons-react.mjs");
    expect(html).toContain("/vendor/hugeicons-core-free-icons.mjs");
  });

  it("routes only the instruction creation form to its local React handler without enabling navigation", async () => {
    const { fixture, html } = await verifyRaw("cult-ui/ai-instructions", true);
    const setup = fixture.setup!;
    expect(setup).toContain("onClickCapture");
    expect(setup).toContain("onKeyDownCapture");
    expect(setup).toContain("#instruction-title");
    expect(setup).toContain("#instruction-description");
    expect(setup).toContain("reportValidity()");
    expect(setup).toContain("preventDefault()");
    expect(setup).toContain('new SubmitEvent("submit"');
    expect(setup).toContain("isComposing");
    expect(setup).not.toMatch(/document\.addEventListener|window\.addEventListener|\.requestSubmit\(|\.submit\(/);
    expect(html).not.toContain("allow-forms");
    expect(html).not.toContain("allow-same-origin");
    for (const source of sources) {
      const detail = catalog.getComponentDetail(`${source}/alert-dialog`, false)!;
      expect(getReactPreviewFixture(detail)?.setup ?? "").not.toContain("SubmitEvent");
    }
  });

  it("keeps the instructions fixture scoped to the selected registry entry", () => {
    const detail = catalog.getComponentDetail("cult-ui/ai-instructions", false)!;
    expect(getReactPreviewFixture({
      ...detail, id: "unrelated/ai-instructions", sourceId: "unrelated",
    })).toBeUndefined();
  });
});
