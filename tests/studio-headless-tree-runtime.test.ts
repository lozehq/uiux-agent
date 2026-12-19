import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const studioDir = fileURLToPath(new URL("../packages/studio/", import.meta.url));
const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const ids = [565, 566, 567, 568, 569, 570, 571, 572, 573, 574, 575, 576, 597, 598, 599].map(id => `originui/comp-${id}`);

// Missing mappings, split peer versions and truncated exports each break these contracts.
describe("Studio native Headless Tree offline graph", () => {
  it.each(["core", "react"])("maps the complete %s package only at the reviewed version", name => {
    const spec = `@headless-tree/${name}`;
    const url = getLocalPreviewVendorUrl(spec);
    expect(url).toContain(`/vendor/headless-tree-${name}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${spec}@1.8.1`)).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${spec}@^1.8.1`])).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${spec}@1.0.0`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${spec}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${spec}/package.json`)).toBeUndefined();
  });

  it("rejects local peers when either declared tree package is incompatible", () => {
    expect(getLocalPreviewVendorUrl("@headless-tree/react", ["@headless-tree/core@1.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@headless-tree/core", ["@headless-tree/react@1.0.0"])).toBeUndefined();
  });

  it.each(ids)("keeps the original %s with a fully local tree graph", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/headless-tree-core.mjs");
      expect(result.html).toContain("/vendor/headless-tree-react.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it.each([
    ['import {selectionFeature} from "@headless-tree/core@1.0.0"; import {useTree} from "@headless-tree/react";', "@headless-tree/core@1.0.0"],
    ['import {selectionFeature} from "@headless-tree/core"; import {useTree} from "@headless-tree/react@1.0.0";', "@headless-tree/react@1.0.0"],
  ])("does not mix an explicit foreign tree version with a local peer: %s", async (imports, foreign) => {
    const result = await compiler.compileCustomCodePreview({ framework: "react", code: `${imports}
      export default function Custom() { return <span>{String(selectionFeature) + String(useTree)}</span>; }` });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(`/vendor/npm-v5/${foreign}/+esm`);
    expect(result.html).not.toMatch(/\/vendor\/headless-tree-(?:core|react)\.mjs/);
  });

  it.each([
    'import type { TreeInstance } from "@headless-tree/core@1.0.0";',
    'import { type TreeInstance } from "@headless-tree/core@1.0.0";',
    'export type { TreeInstance } from "@headless-tree/core@1.0.0";',
    'export { type TreeInstance } from "@headless-tree/core@1.0.0";',
  ])("ignores erased type-only declarations when choosing runtime peers: %s", async declaration => {
    const result = await compiler.compileCustomCodePreview({ framework: "react", code: `${declaration}
      import { selectionFeature } from "@headless-tree/core";
      import { useTree } from "@headless-tree/react";
      export default function Custom() { return <span>{String(selectionFeature) + String(useTree)}</span>; }` });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/headless-tree-core.mjs");
    expect(result.html).toContain("/vendor/headless-tree-react.mjs");
    expect(result.html).not.toContain("/vendor/npm-v5/@headless-tree/");
  });

  it("preserves every upstream export and shares feature objects across the emitted graph", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    for (const name of ["core", "react"]) expect(manager.getAsset(`headless-tree-${name}.mjs`)).not.toBeNull();
    const dir = await mkdtemp(path.join(tmpdir(), "studio-headless-tree-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(name => name.startsWith("chunk-") || name.startsWith("headless-tree-"))) {
        const code = manager.getAsset(name)!.code;
        for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), code);
      }
      for (const name of ["core", "react"]) {
        const upstream = await import(pathToFileURL(path.join(studioDir, "node_modules/@headless-tree", name, "dist/index.mjs")).href);
        const emitted = await import(pathToFileURL(path.join(dir, `headless-tree-${name}.mjs`)).href);
        expect(Object.keys(emitted).sort()).toEqual(Object.keys(upstream).sort());
        if (name === "react") expect(emitted.useTree).toBeTypeOf("function");
        else for (const key of ["syncDataLoaderFeature", "selectionFeature", "renamingFeature", "searchFeature", "checkboxesFeature", "dragAndDropFeature", "keyboardDragAndDropFeature", "createTree"]) {
          expect(emitted[key], key).toBeDefined();
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
