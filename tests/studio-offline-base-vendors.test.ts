import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";
import { previewVendorEntries } from "../packages/studio/src/preview-vendor-entries.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

const subpaths = [
  "", "separator", "dialog", "tooltip", "avatar", "direction-provider",
  "collapsible", "checkbox", "scroll-area", "popover", "tabs", "slider",
  "radio-group", "radio", "progress", "checkbox-group", "combobox",
  "toast", "autocomplete", "context-menu", "fieldset", "form",
  "preview-card", "otp-field", "menubar", "navigation-menu",
  "number-field", "meter", "toolbar",
];

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

describe("Studio offline Base UI dependency graph", () => {
  it.each(subpaths)("maps the reviewed Base UI entry '%s' to the shared graph", subpath => {
    const suffix = subpath ? `/${subpath}` : "";
    const specifier = `@base-ui/react${suffix}`;
    const filename = subpath ? `base-ui-${subpath}` : "base-ui";
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(url).not.toContain("/vendor/npm");
    expect(getLocalPreviewVendorUrl(`@base-ui/react@1.8.0${suffix}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, ["@base-ui/react@^1.8.0"])).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, ["@base-ui/react@1.8.0"])).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, ["@base-ui/react@0.0.1"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`@base-ui/react@1.9.0${suffix}`)).toBeUndefined();
  });

  it("does not expose arbitrary package files or internal subpaths", () => {
    for (const specifier of [
      "@base-ui/react/private",
      "@base-ui/react/package.json",
      "@base-ui/react/../internal",
      "@base-ui/react/dialog/internal",
      "@base-ui/react/unknown",
    ]) {
      expect(getLocalPreviewVendorUrl(specifier)).toBeUndefined();
    }
  });

  it("keeps all registered Base UI entries on a single version with unique names", () => {
    const entries = previewVendorEntries.filter(e => e.packageName === "@base-ui/react");
    expect(new Set(entries.map(e => e.version))).toEqual(new Set(["1.8.0"]));
    expect(new Set(entries.map(e => e.moduleId)).size).toBe(entries.length);
    expect(new Set(entries.map(e => e.name)).size).toBe(entries.length);
    expect(entries.length).toBeGreaterThanOrEqual(42);
  });

  it.each([
    ["cossui/avatar", "avatar"],
    ["hextaui/avatar", "avatar"],
    ["hextaui/attachment", "scroll-area"],
    ["cossui/autocomplete", "autocomplete"],
    ["cossui/checkbox", "checkbox"],
    ["hextaui/checkbox", "checkbox-group"],
    ["cossui/slider", "slider"],
    ["cossui/tabs", "tabs"],
    ["cossui/radio-group", "radio-group"],
    ["cossui/number-field", "number-field"],
    ["cossui/meter", "meter"],
    ["cossui/toolbar", "toolbar"],
    ["shadcn-base-luma/toast", "toast"],
    ["shadcn-base-maia/hover-card", "preview-card"],
    ["shadcn-base-lyra/button-group", "separator"],
    ["shadcn-base-mira/context-menu", "context-menu"],
    ["chanhdai/github-stars", "tooltip"],
  ])("compiles the original %s with offline %s", async (id, subpath) => {
    const detail = catalog.getComponentDetail(id!, false);
    expect(detail, id).toBeTruthy();
    const result = await compiler.compileComponentPreview(detail!, {
      mode: "raw",
      embed: true,
      useLocalTailwind: true,
    });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).toContain(`/vendor/base-ui-${subpath}.mjs`);
    expect(result.html).not.toContain("/vendor/npm-v5/@base-ui/react/");
    expect(result.html).not.toContain("allow-same-origin");
    expect(result.html).not.toContain("allow-forms");
  });
});
