import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const entries = [
  ["gsap", "3.13.0", "gsap"],
  ["gsap/ScrollTrigger", "3.13.0", "gsap-ScrollTrigger"],
  ["gsap/SplitText", "3.13.0", "gsap-SplitText"],
  ["gsap/ScrambleTextPlugin", "3.13.0", "gsap-ScrambleTextPlugin"],
  ["gsap/Draggable", "3.13.0", "gsap-Draggable"],
  ["@gsap/react", "2.1.2", "gsap-react"],
] as const;

describe("Studio shared GSAP offline browser graph", () => {
  it.each(entries)("resolves the reviewed %s entry and rejects different versions", (specifier, version, filename) => {
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    const packageName = specifier.startsWith("@") ? "@gsap/react" : "gsap";
    const suffix = specifier.slice(packageName.length);
    expect(getLocalPreviewVendorUrl(`${packageName}@${version}${suffix}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${packageName}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${packageName}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${packageName}@0.0.1${suffix}`)).toBeUndefined();
  });

  it("does not mix hook or plugin entries with a different declared GSAP peer", () => {
    expect(getLocalPreviewVendorUrl("@gsap/react", ["gsap@3.12.5"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("gsap/ScrollTrigger", ["@gsap/react@1.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@gsap/react", ["gsap@^3.13.0", "@gsap/react@^2.1.2"])).toBeDefined();
  });

  it.each([
    ['import gsap from "gsap@3.12.5"; import { useGSAP } from "@gsap/react";', "gsap@3.12.5", "String(gsap.version) + String(useGSAP)"],
    ['import gsap from "gsap"; import { useGSAP } from "@gsap/react@1.0.0";', "@gsap/react@1.0.0", "String(gsap.version) + String(useGSAP)"],
    ['import gsap from "gsap"; import { ScrollTrigger } from "gsap@3.12.5/ScrollTrigger";', "gsap@3.12.5/ScrollTrigger", "String(gsap.version) + String(ScrollTrigger)"],
    ['import gsap from "gsap"; const plugin = import("gsap@3.12.5/SplitText");', "gsap@3.12.5/SplitText", "String(gsap.version) + String(plugin)"],
  ])("preserves a whole external graph for incompatible imports: %s", async (imports, external, expression) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react", code: `${imports}\nexport default function Custom() { return <div>{${expression}}</div>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(`/vendor/npm-v5/${external}/+esm`);
    expect(result.html).not.toMatch(/\/vendor\/gsap(?:[-.]|\/)/);
  });

  it("ignores string examples that are not actual GSAP imports", async () => {
    const result = await compiler.compileCustomCodePreview({framework: "react", code: `
      import gsap from "gsap"; const example = 'import gsap from "gsap@3.12.5";';
      export default function Custom() { return <div>{example + gsap.version}</div>; }
    `});
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/gsap.mjs");
  });

  it("does not map arbitrary GSAP packages or plugins", () => {
    for (const spec of ["gsap/private", "gsap/all", "gsap/package.json", "@gsap/react/private"]) {
      expect(getLocalPreviewVendorUrl(spec)).toBeUndefined();
    }
  });

  it.each([
    "reactbits/animatedcontent-ts-css", "reactbits/scrambledtext-ts-css",
    "reactbits/shuffle-ts-tw", "reactbits/splittext-ts-css",
    "obsidianui/draggable-marquee", "crucibleui/cleave", "crucibleui/runnel",
  ])("preserves the original %s and replaces only its reviewed dependencies", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/gsap.mjs");
      expect(result.html).not.toMatch(/\/vendor\/npm-v5\/(?:gsap|@gsap\/react)/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("keeps complete core and plugin exports for custom previews", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import gsap, { gsap as named, TweenMax, TimelineMax, Power2 } from "gsap";
        import ScrollTrigger, { ScrollTrigger as namedTrigger } from "gsap/ScrollTrigger";
        export default function Example() { return <span>{String(gsap === named && ScrollTrigger === namedTrigger && !!TweenMax && !!TimelineMax && !!Power2)}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/gsap.mjs");
    expect(result.html).toContain("/vendor/gsap-ScrollTrigger.mjs");
    expect(result.html).not.toContain("/vendor/npm-v5/gsap");
  });

  it("builds importable complete exports with one core runtime and closed chunks", async () => {
    const manager = new VendorBundleManager(
      fileURLToPath(new URL("../style-library/", import.meta.url)),
      fileURLToPath(new URL("../packages/studio/", import.meta.url)),
    );
    await manager.ensureReady();
    for (const [, , filename] of entries) expect(manager.getAsset(`${filename}.mjs`), filename).not.toBeNull();
    const dir = await mkdtemp(path.join(tmpdir(), "studio-gsap-graph-"));
    try {
      await Promise.all(manager.listAssetNames().map(async name => {
        const asset = manager.getAsset(name)!;
        for (const match of asset.code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), asset.code);
      }));
      const core = await import(pathToFileURL(path.join(dir, "gsap.mjs")).href);
      expect(core.default).toBe(core.gsap);
      for (const key of ["TweenMax", "TimelineMax", "Power2", "CSSPlugin"]) expect(core[key]).toBeDefined();
      for (const plugin of ["ScrollTrigger", "SplitText", "ScrambleTextPlugin", "Draggable"]) {
        const module = await import(pathToFileURL(path.join(dir, `gsap-${plugin}.mjs`)).href);
        expect(module.default).toBe(module[plugin]);
      }
      const hook = await import(pathToFileURL(path.join(dir, "gsap-react.mjs")).href);
      expect(hook.useGSAP).toBeTypeOf("function");
      const value = { x: 0 };
      const tween = core.gsap.to(value, { x: 10, duration: 1, paused: true });
      expect(tween.parent).toBe(core.gsap.globalTimeline);
      tween.progress(1);
      expect(value.x).toBe(10);
      tween.kill();
      core.gsap.ticker.sleep();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
