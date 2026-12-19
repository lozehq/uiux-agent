import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const entries = [
  ["cuelume", "0.2.10", "cuelume"],
  ["ogl", "1.0.11", "ogl"],
  ["canvas-confetti", "1.9.4", "canvas-confetti"],
  ["matter-js", "0.20.0", "matter-js"],
  ["@number-flow/react", "0.6.2", "number-flow-react"],
  ["react-qr-code", "2.2.0", "react-qr-code"],
] as const;

describe("Studio offline graphics and interaction runtimes", () => {
  it.each(entries)("resolves only reviewed versions of %s", (name, version, filename) => {
    const url = getLocalPreviewVendorUrl(name);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${name}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(name, [`${name}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(name, [`${name}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${name}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${name}/package.json`)).toBeUndefined();
  });

  it.each([
    ["goopui-react/accordion", "cuelume"],
    ["goopui-vue/accordion", "cuelume"],
    ["magicui/confetti", "canvas-confetti"],
    ["watermelon/bento-4", "matter-js"],
    ["watermelon/bento-2", "number-flow-react"],
    ["reactbits/fallingtext-js-css", "matter-js"],
    ["reactbits/crystalizedball-js-css", "ogl"],
    ["shadcn-aria-maia/preview-02", "react-qr-code"],
  ] as const)("preserves the original %s preview using %s", async (id, filename) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedDemo).toBe(false);
      expect(result.usedComponentId).toBe(id);
      expect(result.html).toContain(`/vendor/${filename}.mjs?v=`);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      if (filename === "cuelume") {
        expect(result.html).toMatch(/import\(["']\/vendor\/cuelume\.mjs\?v=[^"']+["']\)/);
        expect(result.html).not.toContain("/vendor/npm-v5/cuelume/");
      }
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("does not expose the unreviewed Cuelume themes subpath", () => {
    expect(getLocalPreviewVendorUrl("cuelume/themes")).toBeUndefined();
  });
});
