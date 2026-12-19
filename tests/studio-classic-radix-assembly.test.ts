import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const contracts = [
  ["toast", "Toast", ["ToastProvider", "ToastViewport", "ToastTitle", "ToastDescription", "ToastClose"]],
  ["alert-dialog", "AlertDialog", ["AlertDialogTrigger", "AlertDialogContent", "AlertDialogCancel", "AlertDialogAction"]],
  ["label", "Label", ["htmlFor", "input"]],
  ["dropdown-menu", "DropdownMenu", ["DropdownMenuTrigger", "DropdownMenuContent", "DropdownMenuItem"]],
  ["collapsible", "Collapsible", ["CollapsibleTrigger", "CollapsibleContent"]],
  ["radio-group", "RadioGroup", ["RadioGroupItem", "defaultValue"]],
  ["context-menu", "ContextMenu", ["ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem"]],
] as const;

async function verify(id: string, name: string, parts: readonly string[]) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const original = detail.sourceFiles.map(file => file.content);
  const fixture = getReactPreviewFixture(detail);
  expect(fixture?.exportName, id).toBe(name);
  expect(fixture?.render, id).toBeTruthy();
  const jsx = `${fixture?.setup ?? ""} ${fixture?.render ?? ""}`;
  expect(jsx).toContain("<Component");
  for (const part of parts) expect(jsx, `${id}: ${part}`).toContain(part);
  expect(jsx).not.toMatch(/fetch\(|localStorage|sessionStorage|dangerouslySetInnerHTML/);
  for (const embed of [true, false]) {
    const result = await compiler.compileComponentPreview(detail, {
      mode: "raw", embed, useLocalTailwind: true,
    });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).toContain("function PreviewFixture(");
    expect(result.html).not.toContain("/vendor/npm-v5/");
    expect(result.html).not.toContain("allow-same-origin");
    expect(result.html).not.toContain("allow-forms");
  }
  expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  expect(getReactPreviewFixture({
    ...detail, id: `unrelated/${detail.slug}`, sourceId: "unrelated",
  })).toBeUndefined();
  return fixture!;
}

describe("Studio classic Radix native preview assembly", () => {
  for (const source of ["shadcn-default", "shadcn-new-york"]) {
    it.each(contracts)(`${source}/%s renders its native children`, async (slug, name, parts) => {
      const fixture = await verify(`${source}/${slug}`, name, parts);
      if (slug === "toast") {
        expect(fixture.entryFile).toBe("toast.tsx");
        const jsx = `${fixture.setup ?? ""} ${fixture.render}`;
        expect(jsx).toContain("onOpenChange");
        expect(jsx).toContain("React.useState");
        expect(jsx).toMatch(/<TargetMod\.ToastViewport[^>]*className="[^"]*\bright-0\b/);
        expect(jsx).toContain('aria-label="Dismiss notification"');
        expect(jsx).not.toContain("TargetMod.Toaster");
      }
    });
  }

  it("uses the native Cult UI choice poll with interactive local voting", async () => {
    const fixture = await verify("cult-ui/choice-poll", "ChoicePollRoot", [
      "ChoicePollTitle", "ChoicePollOptions", "ChoicePollOption",
      "ChoicePollIndicator", "ChoicePollLabel", "ChoicePollPercentage",
      "ChoicePollFooter", "onValueChange", "hasVoted", "showResults", "votes",
    ]);
    expect(fixture.setup).toContain("React.useState");
    expect(fixture.setup).not.toContain("setInterval");
  });
});
