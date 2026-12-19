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

const imageConsumers = new Set([
  "originui/comp-50",
  "originui/comp-328",
  "originui/comp-329",
  "watermelon/input-mask-2",
  "watermelon/input-mask-4",
]);

const allIds = [
  "originui/comp-47",
  "originui/comp-48",
  "originui/comp-49",
  "originui/comp-50",
  "originui/comp-328",
  "originui/comp-329",
  "watermelon/input-mask-2",
  "watermelon/input-mask-3",
  "watermelon/input-mask-4",
  "watermelon/input-mask-5",
];

describe("Studio native react-payment-inputs offline runtime", () => {
  it("maps root and /images only at the reviewed 1.2.0 version", () => {
    const rootUrl = getLocalPreviewVendorUrl("react-payment-inputs");
    const imagesUrl = getLocalPreviewVendorUrl("react-payment-inputs/images");
    expect(rootUrl).toContain("/vendor/react-payment-inputs.mjs?v=");
    expect(imagesUrl).toContain("/vendor/react-payment-inputs-images.mjs?v=");
    expect(getLocalPreviewVendorUrl("react-payment-inputs@1.2.0")).toBe(rootUrl);
    expect(getLocalPreviewVendorUrl("react-payment-inputs@1.2.0/images")).toBe(imagesUrl);
    expect(getLocalPreviewVendorUrl("react-payment-inputs", ["react-payment-inputs@^1.2.0"])).toBe(rootUrl);
    expect(getLocalPreviewVendorUrl("react-payment-inputs/images", ["react-payment-inputs@~1.2.0"])).toBe(imagesUrl);
    expect(getLocalPreviewVendorUrl("react-payment-inputs", ["react-payment-inputs@1.1.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-payment-inputs/images", ["react-payment-inputs@2.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-payment-inputs/private")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-payment-inputs/package.json")).toBeUndefined();
  });

  it.each(allIds)("compiles %s offline with zero dynamic npm dependencies", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/react-payment-inputs.mjs");
      if (imageConsumers.has(id)) {
        expect(result.html).toContain("/vendor/react-payment-inputs-images.mjs");
      }
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each([
    [
      'import { usePaymentInputs } from "react-payment-inputs@1.1.0"; import images from "react-payment-inputs/images";',
      "/vendor/npm-v5/react-payment-inputs@1.1.0/+esm",
    ],
    [
      'import { usePaymentInputs } from "react-payment-inputs"; import images from "react-payment-inputs@1.1.0/images";',
      "/vendor/npm-v5/react-payment-inputs@1.1.0/images/+esm",
    ],
    [
      'import { PaymentInputsWrapper, usePaymentInputs } from "react-payment-inputs"; import images from "react-payment-inputs/images";',
      "/vendor/npm-v5/react-payment-inputs/+esm",
    ],
    [
      'import * as RPI from "react-payment-inputs"; import images from "react-payment-inputs/images"; const usePaymentInputs = RPI.usePaymentInputs;',
      "/vendor/npm-v5/react-payment-inputs/+esm",
    ],
  ])("falls back as one graph when a foreign version or PaymentInputsWrapper is requested: %s", async (imports, expectedProxy) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof usePaymentInputs + typeof images}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(/\/vendor\/react-payment-inputs(?:-images)?\.mjs/);
  });

  it("falls back when re-exporting * or dynamically importing the root entry", async () => {
    const reexport = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `export * from "react-payment-inputs";
        export default function Custom() { return <span>ok</span>; }`,
    });
    expect(reexport.compileError).toBeNull();
    expect(reexport.html).toContain("/vendor/npm-v5/react-payment-inputs/+esm");
    expect(reexport.html).not.toContain("/vendor/react-payment-inputs.mjs");

    const dynamic = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `export default function Custom() {
        const load = () => import("react-payment-inputs");
        return <button onClick={load}>load</button>;
      }`,
    });
    expect(dynamic.compileError).toBeNull();
    expect(dynamic.html).toContain("/vendor/npm-v5/react-payment-inputs/+esm");
    expect(dynamic.html).not.toContain("/vendor/react-payment-inputs.mjs");

    for (const expr of [
      '("react-payment-inputs")',
      '("react-payment-inputs" as const)',
      '("react-" + "payment-inputs")',
    ]) {
      const wrapped = await compiler.compileCustomCodePreview({
        framework: "react",
        code: `export default function Custom() {
          const load = () => import(${expr});
          return <button onClick={load}>load</button>;
        }`,
      });
      expect(wrapped.compileError, expr).toBeNull();
      expect(wrapped.html, expr).toContain("/vendor/npm-v5/react-payment-inputs/+esm");
      expect(wrapped.html, expr).not.toContain("/vendor/react-payment-inputs.mjs");
    }

    const escaped = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { PaymentInputsWrapper } from "react\\u002dpayment-inputs";
        export default function Custom() { return <span>{typeof PaymentInputsWrapper}</span>; }`,
    });
    expect(escaped.compileError).toBeNull();
    expect(escaped.html).toContain("/vendor/npm-v5/react-payment-inputs/+esm");
    expect(escaped.html).not.toContain("/vendor/react-payment-inputs.mjs");
  });

  it("uses TS script kind for .ts virtual files and ignores erased ambient declare blocks", async () => {
    const { hasPaymentInputsConflict } = await import("../packages/studio/src/preview-payment-inputs-runtime.js");
    expect(
      hasPaymentInputsConflict([
        [
          "/vault/custom/helper.ts",
          {
            content: `export const load = <T>() => import("react-payment-inputs").then(m => m.PaymentInputsWrapper);`,
          },
        ],
      ]),
    ).toBe(true);

    const ambient = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `declare module "my-payment-adapter" {
          export { PaymentInputsWrapper } from "react-payment-inputs";
        }
        import { usePaymentInputs } from "react-payment-inputs";
        export default function Custom() { return <span>{typeof usePaymentInputs}</span>; }`,
    });
    expect(ambient.compileError).toBeNull();
    expect(ambient.html).toContain("/vendor/react-payment-inputs.mjs");
    expect(ambient.html).not.toContain("/vendor/npm-v5/react-payment-inputs");
  });

  it.each([
    'import type { PaymentInputsWrapper } from "react-payment-inputs";',
    'import type { CardImages } from "react-payment-inputs@1.1.0/images";',
    'export type { CardImages } from "react-payment-inputs@1.1.0/images";',
  ])("ignores erased type-only declarations when choosing the local payment-inputs graph: %s", async (declaration) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${declaration}
        import { type PaymentInputsWrapper, usePaymentInputs } from "react-payment-inputs";
        import images from "react-payment-inputs/images";
        export default function Custom() { return <span>{typeof usePaymentInputs + typeof images}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/react-payment-inputs.mjs");
    expect(result.html).toContain("/vendor/react-payment-inputs-images.mjs");
    expect(result.html).not.toContain("/vendor/npm-v5/react-payment-inputs");
  });

  it("emits react-payment-inputs and /images with expected exports and reachable chunks", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    expect(manager.getAsset("react-payment-inputs.mjs")).not.toBeNull();
    expect(manager.getAsset("react-payment-inputs-images.mjs")).not.toBeNull();

    const dir = await mkdtemp(path.join(tmpdir(), "studio-payment-inputs-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(
        (n) =>
          n.startsWith("chunk-") ||
          n === "react-payment-inputs.mjs" ||
          n === "react-payment-inputs-images.mjs" ||
          n === "react.mjs" ||
          n === "react-jsx-runtime.mjs",
      )) {
        const code = manager.getAsset(name)!.code;
        for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), code);
      }

      const emittedRoot = await import(pathToFileURL(path.join(dir, "react-payment-inputs.mjs")).href);
      expect(Object.keys(emittedRoot).sort()).toEqual([
        "PaymentInputsContainer",
        "getCVCError",
        "getCardNumberError",
        "getExpiryDateError",
        "getZIPError",
        "usePaymentInputs",
      ]);
      for (const fn of Object.values(emittedRoot)) {
        expect(fn).toBeTypeOf("function");
      }
      expect(emittedRoot.getCardNumberError("4242 4242 4242 4242")).toBeUndefined();
      expect(emittedRoot.getCardNumberError("1234")).toBeTypeOf("string");
      expect(emittedRoot.getExpiryDateError("12 / 29")).toBeUndefined();
      expect(emittedRoot.getCVCError("123")).toBeUndefined();

      const emittedImages = await import(pathToFileURL(path.join(dir, "react-payment-inputs-images.mjs")).href);
      expect(emittedImages.default).toBeDefined();
      expect(Object.keys(emittedImages.default).sort()).toEqual([
        "amex",
        "dinersclub",
        "discover",
        "hipercard",
        "jcb",
        "mastercard",
        "placeholder",
        "troy",
        "unionpay",
        "visa",
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
