import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { STUDIO_PREVIEW_CSP } from "../packages/studio/src/app.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { adaptOriginCropperAssets } from "../packages/studio/src/preview-cropper-assets.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const studioDir = fileURLToPath(new URL("../packages/studio/", import.meta.url));
const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const demoIds = [554, 555, 556, 557, 558, 559, 560, 561, 562, 563, 564].map(n => `originui/comp-${n}`);
const allIds = ["originui/cropper", ...demoIds];

describe("Studio native Origin Space Image Cropper offline runtime", () => {
  it("maps @origin-space/image-cropper only at the reviewed version and root entry", () => {
    const url = getLocalPreviewVendorUrl("@origin-space/image-cropper");
    expect(url).toContain("/vendor/origin-space-image-cropper.mjs?v=");
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper@0.1.9")).toBe(url);
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper", ["@origin-space/image-cropper@^0.1.9"])).toBe(url);
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper", ["@origin-space/image-cropper@~0.1.9"])).toBe(url);
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper", ["@origin-space/image-cropper@0.1.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper", ["@origin-space/image-cropper@0.2.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper/private")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@origin-space/image-cropper/package.json")).toBeUndefined();
  });

  it("keeps explicit foreign versions on the dynamic proxy instead of the local vendor", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { Cropper } from "@origin-space/image-cropper@0.1.0";
        export default function Custom() { return <span>{typeof Cropper.Root}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/npm-v5/@origin-space/image-cropper@0.1.0/+esm");
    expect(result.html).not.toContain("/vendor/origin-space-image-cropper.mjs");
  });

  it.each(allIds)("compiles %s offline without dynamic npm dependencies or remote demo images", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/origin-space-image-cropper.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("raw.githubusercontent.com/origin-space/origin-images");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("mounts the standalone originui/cropper primitive with a local sample image and all four sub-primitives", async () => {
    const detail = catalog.getComponentDetail("originui/cropper", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true, useLocalTailwind: true });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("data:image/svg+xml");
    expect(result.html).toContain("CropperDescription");
    expect(result.html).toContain("CropperImage");
    expect(result.html).toContain("CropperCropArea");
  });

  it.each([555, 556, 557, 558, 559, 560, 561, 562, 563, 564])(
    "gives originui/comp-%i a block-width stage host so md:flex-1 and w-full croppers do not collapse",
    async (num) => {
      const detail = catalog.getComponentDetail(`originui/comp-${num}`, false)!;
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true, useLocalTailwind: true });
      expect(result.compileError).toBeNull();
      expect(result.html).toContain("w-full max-w-lg");
    },
  );

  it("adapts only the ten reviewed originui cropper image literals with distinct explicit-dimension local SVGs", () => {
    const seen = new Set<string>();
    const sampleUrls = [
      [555, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-01_bcxaic.jpg"],
      [556, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-02_a2xwtd.jpg"],
      [557, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-03_uym8r0.jpg"],
      [558, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-04_jflxhw.jpg"],
      [559, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-05_evczb3.jpg"],
      [560, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-06_dduwky.jpg"],
      [561, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-07_scsejv.jpg"],
      [562, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-08_wneftq.jpg"],
      [563, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-09_qskkln.jpg"],
      [564, "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-10_k24zxk.jpg"],
    ] as const;

    for (const [num, url] of sampleUrls) {
      const virtualPath = `/vault/originui/comp-${num}/comp-${num}.tsx`;
      const input = `<Cropper image="${url}" />`;
      const adapted = adaptOriginCropperAssets(virtualPath, input);
      expect(adapted, virtualPath).not.toContain(url);
      expect(adapted, virtualPath).toContain("data:image/svg+xml");
      const decoded = decodeURIComponent(adapted);
      expect(decoded, virtualPath).toMatch(/width="\d+"/);
      expect(decoded, virtualPath).toMatch(/height="\d+"/);
      seen.add(adapted);

      // Non-target paths and non-matching URLs must remain untouched.
      expect(adaptOriginCropperAssets(`/vault/other/comp-${num}/comp-${num}.tsx`, input)).toBe(input);
      const otherUrl = `<Cropper image="https://example.com/other.jpg" />`;
      expect(adaptOriginCropperAssets(virtualPath, otherUrl)).toBe(otherUrl);
      const suffixedQuery = `<Cropper image="${url}?cache=1" />`;
      expect(adaptOriginCropperAssets(virtualPath, suffixedQuery)).toBe(suffixedQuery);
      const suffixedBackup = `const u = "${url}.backup";`;
      expect(adaptOriginCropperAssets(virtualPath, suffixedBackup)).toBe(suffixedBackup);
    }
    const escapedUrl = "https:\\/\\/raw.githubusercontent.com\\/origin-space\\/origin-images\\/refs\\/heads\\/main\\/cropper-01_bcxaic.jpg";
    const escapedInput = `const a = "${escapedUrl}"; const b = \`${escapedUrl}\`;`;
    const adaptedEscaped = adaptOriginCropperAssets("/vault/originui/comp-555/comp-555.tsx", escapedInput);
    expect(adaptedEscaped).not.toContain("raw.githubusercontent.com");
    expect((adaptedEscaped.match(/data:image\/svg\+xml/g) ?? []).length).toBe(2);
    expect(seen.size).toBe(10);
    expect(adaptOriginCropperAssets("/vault/originui/comp-554/comp-554.tsx", "const x = 1;")).toBe("const x = 1;");
  });

  it("respects an authored default demo and narrowed exports when editing originui/cropper", async () => {
    const previewSource = catalog.getComponentDetail("originui/cropper", false)!;
    const withDefault = await compiler.compileCustomCodePreview({
      framework: "react",
      previewSource,
      code: `import { Cropper as P } from "@origin-space/image-cropper";
        export function Cropper(props) { return <P.Root {...props} />; }
        export default function AuthoredDemo() { return <div data-authored="yes">Custom</div>; }`,
    });
    expect(withDefault.compileError).toBeNull();
    const withDefaultFixture = withDefault.html.match(/function PreviewFixture[\s\S]*?\n\}/)?.[0] ?? "";
    expect(withDefaultFixture).toMatch(/typeof AuthoredDemo === "function" \? .*jsx\d*\(AuthoredDemo/);

    const narrowed = await compiler.compileCustomCodePreview({
      framework: "react",
      previewSource,
      code: `import { Cropper as P } from "@origin-space/image-cropper";
        export function Cropper(props) { return <P.Root {...props} />; }`,
    });
    expect(narrowed.compileError).toBeNull();
    const narrowedFixture = narrowed.html.match(/function PreviewFixture[\s\S]*?\n\}/)?.[0] ?? "";
    expect(narrowedFixture).toContain("void 0 && void 0 && void 0 ?");
    expect(narrowedFixture).toMatch(/: .*jsx\d*\("div", \{ className: "w-full max-w-lg", children: .*jsx\d*\(Component, \{ \.\.\.props \}\)/);
  });

  it("allows blob: strictly in img-src so canvas crop previews render inside the sandbox", () => {
    expect(STUDIO_PREVIEW_CSP).toContain("img-src 'self' data: blob: https:");
    expect(STUDIO_PREVIEW_CSP).toContain("sandbox allow-scripts");
    expect(STUDIO_PREVIEW_CSP).not.toContain("allow-same-origin");
    expect(STUDIO_PREVIEW_CSP).toContain("script-src 'self' 'unsafe-inline' https:");
    expect(STUDIO_PREVIEW_CSP).toContain("connect-src 'self'");
  });

  it("emits origin-space-image-cropper.mjs with full upstream export parity and reachable chunks", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    expect(manager.getAsset("origin-space-image-cropper.mjs")).not.toBeNull();
    const dir = await mkdtemp(path.join(tmpdir(), "studio-image-cropper-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(n => n.startsWith("chunk-") || n === "origin-space-image-cropper.mjs" || n === "react.mjs" || n === "react-jsx-runtime.mjs")) {
        const code = manager.getAsset(name)!.code;
        for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), code);
      }
      const upstream = await import(pathToFileURL(path.join(studioDir, "node_modules/@origin-space/image-cropper/dist/index.mjs")).href);
      const emitted = await import(pathToFileURL(path.join(dir, "origin-space-image-cropper.mjs")).href);
      expect(Object.keys(emitted).sort()).toEqual(Object.keys(upstream).sort());
      expect(emitted.Cropper).toBeDefined();
      for (const member of ["Root", "Image", "CropArea", "Description"]) {
        expect(emitted.Cropper[member], member).toBeTypeOf("function");
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
