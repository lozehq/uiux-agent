import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const ids = [477, 479, 480, 482, 483, 484, 485].map(n => `originui/comp-${n}`);
const url = "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/users-01_fertyx.json";

describe("Studio OriginUI table offline data", () => {
  it.each(ids)("preserves native table behavior with nonempty local records: %s", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    expect(original.some(code => code.includes(url))).toBe(true);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedDemo).toBe(false);
      expect(result.usedComponentId).toBe(id);
      expect(result.html).toContain(`/vault/${id}/`);
      expect(result.html).toContain("/vendor/tanstack-react-table-9.mjs");
      expect(result.html).not.toContain(url);
      expect(result.html).toContain("Alex Morgan");
      expect(result.html).toContain("alex.morgan@example.com");
      expect(result.html).toContain("Engineering");
      expect(result.html).toContain("Excellent");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      expect(result.html).not.toMatch(/(?:window|globalThis)\.fetch\s*=/);
      if (id === "originui/comp-482") {
        expect(result.html).toContain("Prefers email updates");
      }
      if (id === "originui/comp-483") {
        // esbuild may rename the inner data binding to avoid shadowing React state.
        // Both spread operands must still reference the same local dataset.
        expect(result.html).toMatch(/setData\(\[\.\.\.([A-Za-z_$][\w$]*),\s*\.\.\.\1\]\)/);
      }
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it.each(ids)("constrains the native table wrapper without hiding wide columns: %s", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError).toBeNull();
      expect(result.html).toContain("#root > div");
      expect(result.html).toMatch(/#root > div\s*\{[^}]*min-width:\s*0/);
      expect(result.html).toMatch(/#root > div\s*\{[^}]*max-width:\s*100%/);
      if (id === "originui/comp-485") {
        expect(result.html).toContain("[data-slot=dropdown-menu-trigger]");
        expect(result.html).toContain("flex-wrap: wrap");
      }
    }
  });

  it("does not apply OriginUI table layout rules to unrelated components", async () => {
    const detail = catalog.getComponentDetail("shadcn/button", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    expect(result.html).not.toContain("/* OriginUI table preview */");
  });

  it("preserves user-edited network expressions outside the reviewed data URL", async () => {
    const detail = catalog.getComponentDetail("originui/comp-477", false)!;
    const file = detail.sourceFiles.find(f => f.content.includes(url))!;
    const replacement = "https://example.invalid/other-table-data.json";
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      mode: "raw",
      previewSource: detail,
      fileName: file.fileName,
      code: file.content.replace(url, replacement),
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(replacement);
    expect(result.html).not.toContain("alex.morgan@example.com");
  });

  it("does not replace matching URLs in unrelated custom previews", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `export default function Unrelated() { return <button onClick={() => fetch(${JSON.stringify(url)})}>Load</button>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(url);
    expect(result.html).not.toContain("alex.morgan@example.com");
  });
});
