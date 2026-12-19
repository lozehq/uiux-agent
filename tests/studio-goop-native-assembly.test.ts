import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const common = {
  "alert-dialog": ["GoopAlertDialogTrigger", "GoopAlertDialogContent", "GoopAlertDialogTitle", "GoopAlertDialogCancel", "GoopAlertDialogAction"],
  collapsible: ["GoopCollapsibleTrigger", "GoopCollapsibleContent"],
  "context-menu": ["GoopContextMenuTrigger", "GoopContextMenuContent", "GoopContextMenuItem"],
  dialog: ["GoopDialogTrigger", "GoopDialogContent", "GoopDialogTitle", "GoopDialogClose"],
  drawer: ["GoopDrawerTrigger", "GoopDrawerContent", "GoopDrawerTitle", "GoopDrawerClose"],
  "dropdown-menu": ["GoopDropdownMenuTrigger", "GoopDropdownMenuContent", "GoopDropdownMenuItem"],
  popover: ["GoopPopoverTrigger", "GoopPopoverContent"],
  sheet: ["GoopSheetTrigger", "GoopSheetContent", "GoopSheetTitle", "GoopSheetClose"],
  sonner: ["GoopToaster", "Show notification", "Changes saved"],
};

const react = {
  ...common,
  carousel: ["GoopCarouselContent", "GoopCarouselItem", "GoopCarouselPrevious", "GoopCarouselNext"],
};

const vue = {
  ...common,
  accordion: ["GoopAccordionItem", "GoopAccordionTrigger", "GoopAccordionContent"],
  combobox: ["GoopComboboxAnchor", "GoopComboboxInput", "GoopComboboxList", "GoopComboboxItem"],
  "number-field": ["GoopNumberFieldContent", "GoopNumberFieldInput", "GoopNumberFieldIncrement", "GoopNumberFieldDecrement"],
  pagination: ["GoopPaginationContent", "GoopPaginationItem", "GoopPaginationNext", "GoopPaginationPrevious"],
  select: ["GoopSelectTrigger", "GoopSelectContent", "GoopSelectItem", "GoopSelectValue"],
  sidebar: ["GoopSidebarProvider", "GoopSidebarTrigger", "GoopSidebarContent", "GoopSidebarMenu"],
  tabs: ["GoopTabsList", "GoopTabsTrigger", "GoopTabsContent"],
};

const cases = [
  ...Object.entries(react).map(([slug, parts]) => ({ id: `goopui-react/${slug}`, framework: "react", parts })),
  ...Object.entries(vue).map(([slug, parts]) => ({ id: `goopui-vue/${slug}`, framework: "vue", parts })),
];

describe("Studio original GoopUI compound previews", () => {
  it.each(cases)("assembles the original $id and its native children", async ({ id, framework, parts }) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    const slug = detail.slug;
    const root = slug === "sonner" ? "GoopToaster" :
      "Goop" + slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join("");

    if (framework === "react") {
      const fixture = getReactPreviewFixture(detail);
      expect(fixture?.exportName, id).toBe(root);
      expect(fixture?.entryFile).toBe(`${root}.tsx`);
      expect(fixture?.render).toBeTruthy();
      const jsx = `${fixture?.setup ?? ""} ${fixture?.render ?? ""}`;
      expect(jsx).toContain("<Component");
      for (const part of parts) {
        if (part !== root) expect(jsx, `${id}: ${part}`).toContain(part);
      }
      expect(jsx).not.toMatch(/fetch\(|localStorage|sessionStorage|dangerouslySetInnerHTML/);
      expect(getReactPreviewFixture({
        ...detail, id: `unrelated/${slug}`, sourceId: "unrelated",
      })).toBeUndefined();
    }

    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.framework).toBe(framework);
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain(`/vault/${id}/${root}.${framework === "vue" ? "vue" : "tsx"}`);
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      expect(result.html).not.toContain('data-preview-status="compile-error"');

      if (framework === "vue") {
        expect(result.html).toContain("data-goop-preview");
        for (const part of parts) expect(result.html, `${id}: ${part}`).toContain(part);
        expect(result.html).toContain('id="vue-root"');
      } else {
        expect(result.html).toContain("function PreviewFixture(");
      }
      if (id === "goopui-vue/sidebar") {
        expect(result.html).not.toMatch(/document\.cookie\s*=/);
        expect(result.html).not.toContain("document.cookie.includes");
      }
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it.each(["dialog", "alert-dialog"])("preserves fixed positioning before the GoopUI %s animation attaches", async slug => {
    const detail = catalog.getComponentDetail(`goopui-react/${slug}`, false)!;
    const fixture = getReactPreviewFixture(detail)!;
    expect(fixture.render).toContain('position: "fixed"');
    expect(fixture.render).toContain('maxHeight: "calc(100dvh - 16px)"');
    expect(fixture.render).toContain('overflowY: "auto"');
    expect(fixture.render).not.toContain("goo={false}");
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed });
      expect(result.compileError).toBeNull();
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain('position: "fixed"');
      expect(result.html).not.toContain("allow-same-origin");
    }
  });

  it.each(["drawer", "sheet"])("does not force the centered dialog layout onto %s", slug => {
    const detail = catalog.getComponentDetail(`goopui-react/${slug}`, false)!;
    const fixture = getReactPreviewFixture(detail)!;
    expect(fixture.render).not.toContain('position: "fixed"');
    expect(fixture.render).not.toContain("goo={false}");
  });

  it("keeps unrelated Vue previews outside the GoopUI adapter", async () => {
    const detail = catalog.getComponentDetail("uiux-native/elastic-kanban-board", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    expect(result.compileError).toBeNull();
    expect(result.html).not.toContain("data-goop-preview");
    expect(result.html).toContain("kanban-board");
  });

  it("preserves the existing GoopUI Vue button preview", async () => {
    const detail = catalog.getComponentDetail("goopui-vue/button", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("Goop Button");
    expect(result.usedDemo).toBe(false);
  });
});
