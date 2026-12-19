import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const cases = [
  ["cossui/command", "Command", ["CommandInput", "CommandList", "CommandItem"]],
  ["cossui/tooltip", "Tooltip", ["TooltipProvider", "TooltipTrigger", "TooltipPopup"]],
  ["cossui/collapsible", "Collapsible", ["CollapsibleTrigger", "CollapsiblePanel"]],
  ["cossui/autocomplete", "Autocomplete", ["AutocompleteInput", "AutocompletePopup", "AutocompleteItem"]],
  ["cossui/drawer", "Drawer", ["DrawerTrigger", "DrawerPopup", "DrawerTitle", "DrawerClose"]],
  ["shadcn-base-luma/combobox", "Combobox", ["ComboboxInput", "ComboboxContent", "ComboboxItem"]],
  ["cossui/checkbox-group", "CheckboxGroup", ["Checkbox"]],
  ["cossui/combobox", "Combobox", ["ComboboxInput", "ComboboxPopup", "ComboboxItem"]],
  ["hextaui/combobox", "Combobox", ["ComboboxInput", "ComboboxContent", "ComboboxItem"]],
  ["cossui/context-menu", "ContextMenu", ["ContextMenuTrigger", "ContextMenuPopup", "ContextMenuItem"]],
  ["hextaui/context-menu", "ContextMenu", ["ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem"]],
  ["cossui/fieldset", "Fieldset", ["FieldsetLegend", "input"]],
  ["cossui/form", "Form", ["input"]],
  ["cossui/otp-field", "OTPField", ["OTPFieldInput"]],
  ["cossui/number-field", "NumberField", ["NumberFieldGroup", "NumberFieldInput", "NumberFieldIncrement", "NumberFieldDecrement"]],
  ["cossui/radio-group", "RadioGroup", ["Radio"]],
  ["shadcn-base-mira/context-menu", "ContextMenu", ["ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem"]],
] as const;

describe("Studio native Base UI compound assembly", () => {
  it.each(cases)("mounts the original %s with its required child elements", async (id, name, parts) => {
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
      expect(result.usedDemo).toBe(false);
      expect(result.usedComponentId).toBe(id);
      expect(result.html).toContain("function PreviewFixture(");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      expect(result.html).not.toContain('data-preview-status="compile-error"');
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it.each(cases)("does not apply the %s fixture to an unrelated source", (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(getReactPreviewFixture({
      ...detail, id: `unrelated/${detail.slug}`, sourceId: "unrelated",
    })).toBeUndefined();
  });
});
