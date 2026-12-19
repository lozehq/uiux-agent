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

const variants = ["array", "checkbox", "complex", "demo", "input", "radiogroup", "select", "switch", "textarea"];
const formischIds = variants.map((v) => `shadcn/form-formisch-${v}`);
const tanstackIds = variants.map((v) => `shadcn/form-tanstack-${v}`);

describe("Studio native Formisch, Valibot, and TanStack Form offline runtimes", () => {
  it.each([
    ["@formisch/react", "1.2.0", "formisch-react", "0.9.0"],
    ["valibot", "1.6.0", "valibot", "1.0.0"],
    ["@tanstack/react-form", "1.33.6", "tanstack-react-form", "1.0.0"],
  ])("maps %s only at the reviewed %s version and root entry", (pkg, version, asset, foreign) => {
    const url = getLocalPreviewVendorUrl(pkg);
    expect(url).toContain(`/vendor/${asset}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${pkg}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@~${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@${foreign}`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/package.json`)).toBeUndefined();
  });

  it("rejects local Formisch/Valibot peers when either coupled package declares an incompatible version", () => {
    expect(getLocalPreviewVendorUrl("@formisch/react", ["valibot@1.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("valibot", ["@formisch/react@0.9.0"])).toBeUndefined();
  });

  it.each(formischIds)("compiles %s offline with local Formisch and Valibot", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/formisch-react.mjs");
      expect(result.html).toContain("/vendor/valibot.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each(tanstackIds)("compiles %s offline with local TanStack Form", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/tanstack-react-form.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each([
    [
      'import { useForm } from "@formisch/react@0.9.0"; import * as v from "valibot";',
      "/vendor/npm-v5/@formisch/react@0.9.0/+esm",
    ],
    [
      'import { useForm } from "@formisch/react"; import * as v from "valibot@1.0.0";',
      "/vendor/npm-v5/valibot@1.0.0/+esm",
    ],
    [
      'import { useForm } from "@formisch/react"; import * as v from "vali\\u0062ot@1.0.0";',
      "/vendor/npm-v5/valibot@1.0.0/+esm",
    ],
  ])("does not mix incompatible Formisch/Valibot peer versions: %s", async (imports, expectedProxy) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof useForm + typeof v.object}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(/\/vendor\/(?:formisch-react|valibot)\.mjs/);
  });

  it("handles parenthesized/concatenated dynamic imports, .ts files, erased type imports, and ambient blocks", async () => {
    const dyn = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { useForm } from "@formisch/react";
        export default function Custom() {
          const load = () => import(("vali" + "bot@1.0.0") as const);
          return <button onClick={load}>{typeof useForm}</button>;
        }`,
    });
    expect(dyn.compileError).toBeNull();
    expect(dyn.html).toContain("/vendor/npm-v5/valibot@1.0.0/+esm");
    expect(dyn.html).not.toContain("/vendor/formisch-react.mjs");

    const { hasFormischGraphConflict } = await import("../packages/studio/src/preview-form-runtime.js");
    expect(
      hasFormischGraphConflict([
        ["/vault/custom/schema.ts", { content: 'export const load = <T>() => import("valibot@1.0.0");' }],
      ]),
    ).toBe(true);
    expect(
      hasFormischGraphConflict([
        ["/vault/custom/helper.ts", { content: 'export const load = () => import("vali" + "bot@1.0.0");' }],
      ]),
    ).toBe(true);

    for (const expr of ['("valibot@1.0.0")!', '"valibot@" + 1 + ".0.0"']) {
      const special = await compiler.compileCustomCodePreview({
        framework: "react",
        code: `import { useForm } from "@formisch/react";
          export default function Custom() {
            const load = () => import(${expr});
            return <button onClick={load}>{typeof useForm}</button>;
          }`,
      });
      expect(special.compileError, expr).toBeNull();
      expect(special.html, expr).toContain("/vendor/npm-v5/valibot@1.0.0/+esm");
      expect(special.html, expr).not.toContain("/vendor/formisch-react.mjs");
    }

    const erased = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import type { SubmitHandler } from "@formisch/react@0.9.0";
        export type { GenericSchema } from "valibot@1.0.0";
        declare module "custom-form-adapter" {
          export * from "valibot@1.0.0";
        }
        import { useForm } from "@formisch/react";
        import * as v from "valibot";
        export default function Custom() { return <span>{typeof useForm + typeof v.string}</span>; }`,
    });
    expect(erased.compileError).toBeNull();
    expect(erased.html).toContain("/vendor/formisch-react.mjs");
    expect(erased.html).toContain("/vendor/valibot.mjs");
    expect(erased.html).not.toContain("/vendor/npm-v5/");

    const foreignTanstack = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { useForm } from "@tanstack/react-form@1.0.0";
        export default function Custom() { return <span>{typeof useForm}</span>; }`,
    });
    expect(foreignTanstack.compileError).toBeNull();
    expect(foreignTanstack.html).toContain("/vendor/npm-v5/@tanstack/react-form@1.0.0/+esm");
    expect(foreignTanstack.html).not.toContain("/vendor/tanstack-react-form.mjs");
  });

  it("emits Formisch, Valibot, and TanStack Form with full upstream export parity and reachable chunks", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    for (const asset of ["formisch-react.mjs", "valibot.mjs", "tanstack-react-form.mjs"]) {
      expect(manager.getAsset(asset), asset).not.toBeNull();
    }

    const dir = await mkdtemp(path.join(tmpdir(), "studio-forms-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(
        (n) =>
          n.startsWith("chunk-") ||
          n === "formisch-react.mjs" ||
          n === "valibot.mjs" ||
          n === "tanstack-react-form.mjs" ||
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
        ["formisch-react.mjs", "node_modules/@formisch/react/dist/index.js"],
        ["valibot.mjs", "node_modules/valibot/dist/index.mjs"],
        ["tanstack-react-form.mjs", "node_modules/@tanstack/react-form/dist/esm/index.js"],
      ] as const;

      for (const [emittedName, upstreamRel] of checks) {
        const upstream = await import(pathToFileURL(path.join(studioDir, upstreamRel)).href);
        const emitted = await import(pathToFileURL(path.join(dir, emittedName)).href);
        expect(Object.keys(emitted).sort(), emittedName).toEqual(Object.keys(upstream).sort());
      }

      const v = await import(pathToFileURL(path.join(dir, "valibot.mjs")).href);
      const parsed = v.safeParse(v.object({ title: v.pipe(v.string(), v.minLength(3)) }), { title: "hello" });
      expect(parsed.success).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
