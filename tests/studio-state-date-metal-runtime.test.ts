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

const zustandIds = [
  "assistant-ui/assistant-modal",
  "assistant-ui/attachment",
  "assistant-ui/assistant-sidebar",
  "assistant-ui/thread",
  "assistant-ui/chat-b-ai-sdk-quick-start-json",
  "watermelon/workflow-management-dashboard",
];

const jotaiIds = [
  "cult-ui/shader-lens-blur",
  "cult-ui/shader-lens-blur-demo",
  "kibo-ui/calendar",
  "kibo-ui/table",
];

const littleDateIds = [
  "watermelon/calendar-11",
  "watermelon/date-picker-6",
  "shadcn-default/calendar-30",
  "shadcn-new-york/calendar-30",
  "shadcn-default/calendar-31",
  "shadcn-new-york/calendar-31",
];

const metalFxIds = [
  "cult-ui/metal-button",
  "cult-ui/metal-button-demo",
  "spectrumui/metal-button",
  "spectrumui/metal-button-demo",
  "spectrumui/metal-prompt-bar",
  "spectrumui/metal-prompt-bar-demo",
];

describe("Studio native Zustand, Jotai, little-date, and metal-fx offline runtimes", () => {
  it.each([
    ["zustand", "5.1.0", "zustand", "", "4.5.7"],
    ["zustand", "5.1.0", "zustand-react-shallow", "/react/shallow", "4.5.7"],
    ["jotai", "3.1.0", "jotai", "", "2.10.0"],
    ["jotai", "3.1.0", "jotai-utils", "/utils", "2.10.0"],
    ["little-date", "1.2.1", "little-date", "", "1.0.0"],
    ["metal-fx", "2.0.11", "metal-fx", "", "1.0.0"],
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

  it.each([
    ...zustandIds.map((id) => [id, "/vendor/zustand"] as const),
    ...jotaiIds.map((id) => [id, "/vendor/jotai.mjs"] as const),
    ...littleDateIds.map((id) => [id, "/vendor/little-date.mjs"] as const),
    ...metalFxIds.map((id) => [id, "/vendor/metal-fx.mjs"] as const),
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
      'import { create } from "zustand@4.5.7"; import { useShallow } from "zustand/react/shallow";',
      "/vendor/npm-v5/zustand@4.5.7/+esm",
      /\/vendor\/zustand(?:-react-shallow)?\.mjs/,
    ],
    [
      'import { create } from "zustand"; import { useShallow } from "zustand@4.5.7/react/shallow";',
      "/vendor/npm-v5/zustand@4.5.7/react/shallow/+esm",
      /\/vendor\/zustand(?:-react-shallow)?\.mjs/,
    ],
    [
      'import { atom } from "jotai@2.10.0"; import { atomWithStorage } from "jotai/utils";',
      "/vendor/npm-v5/jotai@2.10.0/+esm",
      /\/vendor\/jotai(?:-utils)?\.mjs/,
    ],
    [
      'import { atom } from "jotai"; import { atomWithStorage } from "jotai@2.10.0/utils";',
      "/vendor/npm-v5/jotai@2.10.0/utils/+esm",
      /\/vendor\/jotai(?:-utils)?\.mjs/,
    ],
  ])("keeps multi-subpath zustand/jotai imports on one consistent version graph: %s", async (imports, expectedProxy, localPattern) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof create !== "undefined" ? typeof useShallow : typeof atom + typeof atomWithStorage}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(localPattern);
  });

  it("ignores erased type-only declarations for zustand/jotai and proxies foreign little-date/metal-fx versions", async () => {
    const erased = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import type { StoreApi } from "zustand@4.5.7";
        import type { PrimitiveAtom } from "jotai@2.10.0";
        import { create } from "zustand";
        import { useShallow } from "zustand/react/shallow";
        import { atom } from "jotai";
        import { atomWithStorage } from "jotai/utils";
        export default function Custom() { return <span>{typeof create + typeof useShallow + typeof atom + typeof atomWithStorage}</span>; }`,
    });
    expect(erased.compileError).toBeNull();
    expect(erased.html).toContain("/vendor/zustand.mjs");
    expect(erased.html).toContain("/vendor/zustand-react-shallow.mjs");
    expect(erased.html).toContain("/vendor/jotai.mjs");
    expect(erased.html).toContain("/vendor/jotai-utils.mjs");
    expect(erased.html).not.toContain("/vendor/npm-v5/");

    const foreignSingle = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { formatDateRange } from "little-date@1.0.0";
        import { MetalFx } from "metal-fx@1.0.0";
        export default function Custom() { return <span>{typeof formatDateRange + typeof MetalFx}</span>; }`,
    });
    expect(foreignSingle.compileError).toBeNull();
    expect(foreignSingle.html).toContain("/vendor/npm-v5/little-date@1.0.0/+esm");
    expect(foreignSingle.html).toContain("/vendor/npm-v5/metal-fx@1.0.0/+esm");
    expect(foreignSingle.html).not.toContain("/vendor/little-date.mjs");
    expect(foreignSingle.html).not.toContain("/vendor/metal-fx.mjs");
  });

  it("emits all six vendor modules with full upstream export parity, reachable chunks, and working APIs", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    const assets = [
      "zustand.mjs",
      "zustand-react-shallow.mjs",
      "jotai.mjs",
      "jotai-utils.mjs",
      "little-date.mjs",
      "metal-fx.mjs",
    ] as const;
    for (const asset of assets) expect(manager.getAsset(asset), asset).not.toBeNull();

    const dir = await mkdtemp(path.join(tmpdir(), "studio-state-date-metal-"));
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
        ["zustand.mjs", "node_modules/zustand/esm/index.mjs"],
        ["zustand-react-shallow.mjs", "node_modules/zustand/esm/react/shallow.mjs"],
        ["jotai.mjs", "node_modules/jotai/dist/index.js"],
        ["jotai-utils.mjs", "node_modules/jotai/dist/utils.js"],
        ["little-date.mjs", "node_modules/little-date/dist/es/index.mjs"],
        ["metal-fx.mjs", "node_modules/metal-fx/dist/index.es.js"],
      ] as const;
      for (const [emittedName, upstreamRel] of checks) {
        const upstream = await import(pathToFileURL(path.join(studioDir, upstreamRel)).href);
        const emitted = await import(pathToFileURL(path.join(dir, emittedName)).href);
        expect(Object.keys(emitted).sort(), emittedName).toEqual(Object.keys(upstream).sort());
      }

      const ld = await import(pathToFileURL(path.join(dir, "little-date.mjs")).href);
      expect(ld.formatDateRange(new Date(2026, 0, 1), new Date(2026, 0, 5))).toBeTypeOf("string");
      const z = await import(pathToFileURL(path.join(dir, "zustand.mjs")).href);
      const store = z.create((set: (fn: (s: { count: number }) => { count: number }) => void) => ({
        count: 1,
        inc: () => set((s) => ({ count: s.count + 1 })),
      }));
      store.getState().inc();
      expect(store.getState().count).toBe(2);
      const j = await import(pathToFileURL(path.join(dir, "jotai.mjs")).href);
      const countAtom = j.atom(42);
      expect(countAtom.init).toBe(42);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
