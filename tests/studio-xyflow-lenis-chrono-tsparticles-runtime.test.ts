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

const xyflowIds = [
  "ai-elements/canvas",
  "ai-elements/controls",
  "ai-elements/edge",
  "ai-elements/node",
  "ai-elements/panel",
  "ai-elements/toolbar",
];

const lenisIds = [
  "beui/scroll-progress",
  "beui/scroll-to",
  "beui/smooth-scroll",
  "uselayouts/scroll-stack-deck",
  "uselayouts/stack-scroll-reveal",
];

const chronoIds = [
  "watermelon/date-picker-5",
  "shadcn-default/calendar-29",
  "shadcn-new-york/calendar-29",
];

const particlesIds = [
  "aceternity/compare",
  "aceternity/cover",
  "aceternity/sparkles",
];

describe("Studio native XYFlow, Lenis, chrono-node, and tsParticles offline runtimes", () => {
  it.each([
    ["@xyflow/react", "13.1.0", "xyflow-react", "", "12.0.0"],
    ["lenis", "1.3.31", "lenis", "", "1.1.0"],
    ["lenis", "1.3.31", "lenis-react", "/react", "1.1.0"],
    ["chrono-node", "2.10.3", "chrono-node", "", "2.7.0"],
    ["@tsparticles/react", "3.0.0", "tsparticles-react", "", "4.6.0"],
    ["@tsparticles/slim", "3.9.1", "tsparticles-slim", "", "4.6.0"],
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

  it("rejects local tsParticles peers when either react or slim declares an incompatible version", () => {
    expect(getLocalPreviewVendorUrl("@tsparticles/react", ["@tsparticles/slim@4.6.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@tsparticles/slim", ["@tsparticles/react@4.6.0"])).toBeUndefined();
  });

  it.each([
    ...xyflowIds.map((id) => [id, "/vendor/xyflow-react.mjs"] as const),
    ...lenisIds.map((id) => [id, "/vendor/lenis"] as const),
    ...chronoIds.map((id) => [id, "/vendor/chrono-node.mjs"] as const),
    ...particlesIds.map((id) => [id, "/vendor/tsparticles-react.mjs"] as const),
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
      'import Lenis from "lenis@1.1.0"; import { ReactLenis } from "lenis/react";',
      "/vendor/npm-v5/lenis@1.1.0/+esm",
      /\/vendor\/lenis(?:-react)?\.mjs/,
    ],
    [
      'import Lenis from "lenis"; import { ReactLenis } from "lenis@1.1.0/react";',
      "/vendor/npm-v5/lenis@1.1.0/react/+esm",
      /\/vendor\/lenis(?:-react)?\.mjs/,
    ],
    [
      'import Particles from "@tsparticles/react@4.6.0"; import { loadSlim } from "@tsparticles/slim";',
      "/vendor/npm-v5/@tsparticles/react@4.6.0/+esm",
      /\/vendor\/tsparticles-(?:react|slim)\.mjs/,
    ],
    [
      'import Particles from "@tsparticles/react"; import { loadSlim } from "@tsparticles/slim@4.6.0";',
      "/vendor/npm-v5/@tsparticles/slim@4.6.0/+esm",
      /\/vendor\/tsparticles-(?:react|slim)\.mjs/,
    ],
  ])("does not mix incompatible lenis/tsparticles peer versions: %s", async (imports, expectedProxy, localPattern) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof Lenis !== "undefined" ? typeof ReactLenis : typeof Particles + typeof loadSlim}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(localPattern);
  });

  it("ignores erased type declarations and steps aside local XYFlow fixture for foreign @xyflow/react edits", async () => {
    const erased = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import type Lenis from "lenis@1.1.0";
        import type { IParticlesProps } from "@tsparticles/react@4.6.0";
        import { ReactLenis } from "lenis/react";
        import Particles from "@tsparticles/react";
        import { loadSlim } from "@tsparticles/slim";
        export default function Custom() { return <span>{typeof ReactLenis + typeof Particles + typeof loadSlim}</span>; }`,
    });
    expect(erased.compileError).toBeNull();
    expect(erased.html).toContain("/vendor/lenis-react.mjs");
    expect(erased.html).toContain("/vendor/tsparticles-react.mjs");
    expect(erased.html).toContain("/vendor/tsparticles-slim.mjs");
    expect(erased.html).not.toContain("/vendor/npm-v5/");

    const previewSource = catalog.getComponentDetail("ai-elements/controls", false)!;
    const editedForeignXyflow = await compiler.compileCustomCodePreview({
      framework: "react",
      previewSource,
      code: `import { Controls as P } from "@xyflow/react@12.0.0";
        export const Controls = (props) => <P {...props} />;`,
    });
    expect(editedForeignXyflow.compileError).toBeNull();
    expect(editedForeignXyflow.html).toContain("/vendor/npm-v5/@xyflow/react@12.0.0/+esm");
    expect(editedForeignXyflow.html).not.toContain("/vendor/xyflow-react.mjs");
  });

  it("emits all six vendor modules with bundled styles, full export parity, and working APIs", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    const assets = [
      "xyflow-react.mjs",
      "lenis.mjs",
      "lenis-react.mjs",
      "chrono-node.mjs",
      "tsparticles-react.mjs",
      "tsparticles-slim.mjs",
    ] as const;
    for (const asset of assets) expect(manager.getAsset(asset), asset).not.toBeNull();
    expect(manager.getAsset("xyflow-react.mjs")!.code).toContain("studio-xyflow-styles");
    expect(manager.getAsset("lenis.mjs")!.code).toContain("studio-lenis-styles");

    const dir = await mkdtemp(path.join(tmpdir(), "studio-xyflow-lenis-chrono-"));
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
        ["xyflow-react.mjs", "node_modules/@xyflow/react/dist/index.js"],
        ["lenis.mjs", "node_modules/lenis/dist/lenis.mjs"],
        ["lenis-react.mjs", "node_modules/lenis/dist/lenis-react.mjs"],
        ["chrono-node.mjs", "node_modules/chrono-node/dist/esm/index.js"],
        ["tsparticles-slim.mjs", "node_modules/@tsparticles/slim/esm/index.js"],
      ] as const;
      for (const [emittedName, upstreamRel] of checks) {
        const upstream = await import(pathToFileURL(path.join(studioDir, upstreamRel)).href);
        const emitted = await import(pathToFileURL(path.join(dir, emittedName)).href);
        expect(Object.keys(emitted).sort(), emittedName).toEqual(Object.keys(upstream).sort());
      }

      const particles = await import(pathToFileURL(path.join(dir, "tsparticles-react.mjs")).href);
      expect(particles.default).toBeDefined();
      expect(particles.initParticlesEngine).toBeTypeOf("function");

      const chrono = await import(pathToFileURL(path.join(dir, "chrono-node.mjs")).href);
      const parsed = chrono.parseDate("in 2 days", new Date(2026, 0, 10));
      expect(parsed).toBeInstanceOf(Date);
      expect(parsed.getDate()).toBe(12);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
