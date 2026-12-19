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

const listDataIds = [
  "intentui/grid-list-drag-example",
  "intentui/grid-list-drag-between-item-example",
  "intentui/list-box-rearrange-example",
  "intentui/table-drag-example",
  "intentui/tag-group-with-remove-example",
];

const asyncListIds = [
  "intentui/list-box-infinite-scroll-example",
  "intentui/menu-infinite-scroll-example",
  "intentui/table-infinite-scroll-example",
  "intentui/tree-infinite-scroll-example",
];

const statelyDataIds = [
  "intentui/grid-list-infinite-scroll-example",
  "intentui/table-sorting-example",
  "intentui/tree-drag-example",
];

const ariaI18nIds = [
  "intentui/date-field-controlled-example",
  "intentui/date-picker-controlled-example",
  "intentui/date-range-picker-controlled-example",
];

const d3ShapeIds = [
  "panelui-web/area-chart",
  "panelui-web/line-chart",
  "panelui-web/live-line-chart",
  "panelui-web/mirror-area-chart",
];

describe("Studio native React Stately, React Aria i18n, and d3-shape offline runtimes", () => {
  it.each([
    ["react-stately", "3.51.0", "react-stately-useListData", "/useListData", "3.0.0"],
    ["react-stately", "3.51.0", "react-stately-useAsyncList", "/useAsyncList", "3.0.0"],
    ["@react-stately/data", "3.16.1", "react-stately-data", "", "3.0.0"],
    ["@react-aria/i18n", "3.13.1", "react-aria-i18n", "", "3.0.0"],
    ["d3-shape", "3.2.1", "d3-shape", "", "2.1.0"],
  ])("maps %s%s only at the reviewed %s version", (pkg, version, asset, suffix, foreign) => {
    const spec = pkg + suffix;
    const url = getLocalPreviewVendorUrl(spec);
    expect(url).toContain(`/vendor/${asset}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${pkg}@${version}${suffix}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${pkg}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${pkg}@~${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${pkg}@${foreign}`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/package.json`)).toBeUndefined();
  });

  it("rejects local Stately peers when either react-stately or @react-stately/data declares an incompatible version", () => {
    expect(getLocalPreviewVendorUrl("@react-stately/data", ["react-stately@3.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-stately/useListData", ["@react-stately/data@3.0.0"])).toBeUndefined();
  });

  it.each([
    ...listDataIds.map((id) => [id, "/vendor/react-stately-useListData.mjs"] as const),
    ...asyncListIds.map((id) => [id, "/vendor/react-stately-useAsyncList.mjs"] as const),
    ...statelyDataIds.map((id) => [id, "/vendor/react-stately-data.mjs"] as const),
    ...ariaI18nIds.map((id) => [id, "/vendor/react-aria-i18n.mjs"] as const),
    ...d3ShapeIds.map((id) => [id, "/vendor/d3-shape.mjs"] as const),
  ])("compiles %s offline without dynamic npm dependencies", async (id, expectedVendor) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain(expectedVendor);
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each([
    [
      'import { useListData } from "react-stately@3.0.0/useListData"; import { useAsyncList } from "@react-stately/data";',
      "/vendor/npm-v5/react-stately@3.0.0/useListData/+esm",
    ],
    [
      'import { useListData } from "react-stately/useListData"; import { useAsyncList } from "@react-stately/data@3.0.0";',
      "/vendor/npm-v5/@react-stately/data@3.0.0/+esm",
    ],
  ])("does not mix incompatible Stately peer versions: %s", async (imports, expectedProxy) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof useListData + typeof useAsyncList}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(/\/vendor\/react-stately-(?:useListData|useAsyncList|data)\.mjs/);
  });

  it("ignores erased type-only Stately declarations and proxies foreign @react-aria/i18n and d3-shape versions", async () => {
    const erased = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import type { ListData } from "react-stately@3.0.0/useListData";
        import { useListData } from "react-stately/useListData";
        import { useAsyncList } from "@react-stately/data";
        export default function Custom() { return <span>{typeof useListData + typeof useAsyncList}</span>; }`,
    });
    expect(erased.compileError).toBeNull();
    expect(erased.html).toContain("/vendor/react-stately-useListData.mjs");
    expect(erased.html).toContain("/vendor/react-stately-data.mjs");
    expect(erased.html).not.toContain("/vendor/npm-v5/");

    const foreign = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { useDateFormatter } from "@react-aria/i18n@3.0.0";
        import { curveLinear } from "d3-shape@2.1.0";
        export default function Custom() { return <span>{typeof useDateFormatter + typeof curveLinear}</span>; }`,
    });
    expect(foreign.compileError).toBeNull();
    expect(foreign.html).toContain("/vendor/npm-v5/@react-aria/i18n@3.0.0/+esm");
    expect(foreign.html).toContain("/vendor/npm-v5/d3-shape@2.1.0/+esm");
    expect(foreign.html).not.toContain("/vendor/react-aria-i18n.mjs");
    expect(foreign.html).not.toContain("/vendor/d3-shape.mjs");
  });

  it("emits all five vendor modules with full upstream export parity and reachable chunks", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    const assets = [
      "react-stately-useListData.mjs",
      "react-stately-useAsyncList.mjs",
      "react-stately-data.mjs",
      "react-aria-i18n.mjs",
      "d3-shape.mjs",
    ] as const;
    for (const asset of assets) expect(manager.getAsset(asset), asset).not.toBeNull();

    const dir = await mkdtemp(path.join(tmpdir(), "studio-stately-d3-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(
        (n) =>
          n.startsWith("chunk-") ||
          (assets as readonly string[]).includes(n) ||
          n === "react.mjs" ||
          n === "react-dom.mjs" ||
          n === "react-jsx-runtime.mjs",
      )) {
        const code = manager.getAsset(name)!.code;
        for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), code);
      }

      const checks = [
        ["react-stately-useListData.mjs", "node_modules/react-stately/dist/exports/useListData.mjs"],
        ["react-stately-useAsyncList.mjs", "node_modules/react-stately/dist/exports/useAsyncList.mjs"],
        ["react-stately-data.mjs", "node_modules/@react-stately/data/dist/import.mjs"],
        ["react-aria-i18n.mjs", "node_modules/@react-aria/i18n/dist/import.mjs"],
        ["d3-shape.mjs", "node_modules/d3-shape/dist/d3-shape.mjs"],
      ] as const;
      for (const [emittedName, upstreamRel] of checks) {
        const upstream = await import(pathToFileURL(path.join(studioDir, upstreamRel)).href);
        const emitted = await import(pathToFileURL(path.join(dir, emittedName)).href);
        expect(Object.keys(emitted).sort(), emittedName).toEqual(Object.keys(upstream).sort());
      }

      const d3 = await import(pathToFileURL(path.join(dir, "d3-shape.mjs")).href);
      expect(d3.curveMonotoneX).toBeTypeOf("function");
      expect(d3.line()([[0, 0], [10, 10]])).toBe("M0,0L10,10");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
