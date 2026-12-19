import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileHostedPreviewBundle,
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  stripForSpecializedExport,
  SpecializedExportSanitizationError,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import {
  DiagnosticEnvelopeSchema,
  type SynthesizedUiOutput,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");
const ADMIN_KEY = "{{SECRET_74si26vl}}";
const SIGNING_SECRET = "{{SECRET_zp47w4n4}}";
const TENANT_KEY = "{{SECRET_3z7sz3zc}}";

function output(overrides: Partial<SynthesizedUiOutput> = {}): SynthesizedUiOutput {
  return {
    title: "Sandbox Test",
    designRationale: "Sandbox test output",
    usedCapabilities: [],
    css: ".stage { color: red; }",
    appModuleTs: `export function mountApp(root: HTMLElement): void {
      root.innerHTML = "<main>Safe preview</main>";
    }`,
    ...overrides,
  };
}

function expectSanitizationFailure(value: SynthesizedUiOutput): void {
  let thrown: unknown;
  try {
    stripForSpecializedExport(value, "tenant-test", "art-test");
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(SpecializedExportSanitizationError);
}

describe("Step 3: virtual filesystem hosted bundle", () => {
  it("keeps self-contained preview compilation working", async () => {
    const result = await compileHostedPreviewBundle(output(), null);
    expect(result.minified).toBe(true);
    expect(result.format).toBe("self-contained-html-iife");
    expect(result.html).toContain('<div id="uiux-app"></div>');
    expect(result.html).toContain("Safe preview");
    expect(result.js.length).toBeGreaterThan(20);
    expect(result.css).toContain("color:red");
  });

  it("rejects Node, relative, and absolute host imports instead of reading host files", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "uiux-sandbox-export-"));
    try {
      const hostFile = path.join(tempDir, "host-secret.ts");
      await writeFile(
        hostFile,
        'export const hostSecret = "HOST_FILE_MUST_NOT_BE_BUNDLED";',
        "utf8",
      );
      const relativeHost = path.relative(process.cwd(), hostFile).replaceAll("\\", "/");
      const absoluteHost = hostFile.replaceAll("\\", "/");
      const imports = [
        { line: 'import "node:fs/promises";', expression: '"blocked"' },
        { line: 'import { cn } from "./fixtures/components/lib/cn";', expression: 'cn("blocked")' },
        { line: `import { hostSecret } from "./${relativeHost}";`, expression: "hostSecret" },
        { line: `import { hostSecret } from "${absoluteHost}";`, expression: "hostSecret" },
      ];

      for (const { line, expression } of imports) {
        const candidate = output({
          appModuleTs: `${line}
            export function mountApp(root: HTMLElement): void {
              root.textContent = ${expression};
            }`,
        });
        await expect(compileHostedPreviewBundle(candidate, null)).rejects.toThrow(
          /virtual|allow|module|resolve|import/i,
        );
      }

      const bundlerSource = await readFile(
        path.join(rootDir, "packages/composer/src/bundler.ts"),
        "utf8",
      );
      expect(bundlerSource).not.toContain("resolveDir: process.cwd()");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe("Step 3: AST specialized export sanitizer", () => {
  it("removes marked comments from TSX and CSS while preserving ordinary code", () => {
    const result = stripForSpecializedExport(
      output({
        specializedPageTsx: `// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL
/* @internal private implementation note */
/* VAULT_PROPRIETARY_KERNEL_SENTINEL */
// ordinary documentation stays
export function Page() {
  return <main>Safe component</main>;
}`,
        css: `/* @vault private CSS note */
.stage { color: red; }`,
      }),
      "tenant-test",
      "art-test",
    );

    expect(result.strippedVaultMetadata).toBe(true);
    expect(result.watermarkId).toMatch(/^uiux-wm-[a-f0-9]{16}$/);
    expect(result.code).toContain("ordinary documentation stays");
    expect(result.code).toContain("Safe component");
    expect(result.code).not.toContain("@vault");
    expect(result.code).not.toContain("@internal");
    expect(result.code).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");
    expect(result.css).not.toContain("@vault");
    expect(result.css).toContain("color: red");
  });

  it("also sanitizes the appModuleTs fallback", () => {
    const result = stripForSpecializedExport(
      output({
        specializedPageTsx: undefined,
        appModuleTs: `// @sourceRepo private repository
export function mountApp(root: HTMLElement): void {
  root.textContent = "safe fallback";
}`,
      }),
      "tenant-test",
      "art-test",
    );
    expect(result.code).not.toContain("@sourceRepo");
    expect(result.code).toContain("safe fallback");
  });

  it("fails closed on residual markers in strings, CSS, and malformed TSX", () => {
    expectSanitizationFailure(
      output({
        specializedPageTsx: 'export const leaked = "@vault do-not-export";',
      }),
    );
    expectSanitizationFailure(
      output({
        specializedPageTsx: 'export const leaked = "VAULT_PROPRIETARY_KERNEL_SENTINEL";',
      }),
    );
    expectSanitizationFailure(
      output({
        specializedPageTsx: "export const safe = true;",
        css: ".stage { content: '@vault css-residual'; }",
      }),
    );
    expectSanitizationFailure(
      output({ specializedPageTsx: "export function Broken( {" }),
    );
    expectSanitizationFailure(
      output({
        specializedPageTsx: "export const safe = true;",
        css: '.x::after{content:"/* @vault hidden */"}',
      }),
    );
  });

  it("preserves JavaScript ASI line terminators when removing block comments", () => {
    const result = stripForSpecializedExport(
      output({
        specializedPageTsx: `export function readValue() {
  return/* @vault private
  */{ value: 1 };
}`,
      }),
      "tenant-test",
      "art-test",
    );
    expect(result.code).toMatch(/return\s*\n\s*\{ value: 1 \}/);
  });

  it("cleans comments held by JSX empty expressions", () => {
    const result = stripForSpecializedExport(
      output({
        specializedPageTsx:
          "export const x = <main>{/* @vault hidden */}<span>ok</span></main>;",
      }),
      "tenant-test",
      "art-test",
    );
    expect(result.code).not.toContain("@vault");
    expect(result.code).toContain("<span>ok</span>");
  });
});

describe("Step 3: export failure happens before artifact delivery", () => {
  let store: SqliteRegistryStore;
  let retriever: HybridRetriever;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    retriever = new HybridRetriever(store);
    await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });
  });

  afterAll(() => {
    store.close();
  });

  it("returns EXP diagnostics and saves no artifact when sanitization cannot verify clean output", async () => {
    const delegate = new DeterministicTemplateComposer();
    const composer: UiComposerEngine = {
      mode: "deterministic",
      compose: async (input) => {
        const result = await delegate.compose(input);
        return {
          ...result,
          output: {
            ...result.output,
            specializedPageTsx:
              'export const leaked = "VAULT_PROPRIETARY_KERNEL_SENTINEL";',
          },
        };
      },
    };
    const artifactStore = new PreviewArtifactStore();
    const tenant: TenantPolicy = {
      tenantId: "export-test-tenant",
      apiKey: TENANT_KEY,
      namespaces: ["default"],
      allowSpecializedExport: true,
      maxRequestsPerMinute: 120,
      maxUniqueComponentsPerHour: 30,
    };
    const app = createUiuxApp({
      store,
      retriever,
      composer,
      tenants: [tenant],
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.export",
      artifactStore,
    });

    const response = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "x-trace-id": "trace-export-sanitizer",
      },
      body: JSON.stringify({
        namespace: "default",
        prompt: "Build a pricing page for export",
        componentIds: ["morphing-pricing-matrix"],
        deliveryMode: "specialized-export",
      }),
    });

    expect(response.status).toBe(500);
    expect(artifactStore.size()).toBe(0);
    const raw = (await response.json()) as Record<string, unknown>;
    expect(raw["previewUrl"]).toBeUndefined();
    expect(raw["specializedExport"]).toBeUndefined();
    expect(JSON.stringify(raw)).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");
    const body = DiagnosticEnvelopeSchema.parse(raw);
    expect(body).toMatchObject({
      code: "ERR_EXP_SANITIZE_FAILED",
      error: "export_sanitization_failed",
      ownerModule: "EXP",
      faultDomain: "delivery_policy",
      retryable: false,
      targetRef: { namespace: "default" },
      traceId: "trace-export-sanitizer",
    });
  });
});
