import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileHostedPreviewBundle, resolveBlueprintCompatibility } from "@uiux-agent/composer";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { TaxonomyResponseSchema, UiBlueprintSchema, type DualPlaneComponentAsset, type SynthesizedUiOutput } from "@uiux-agent/schema";
import { describe, expect, it, vi } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");

function makeAsset(id: string, framework: "react-tsx" | "vue-sfc", category: string): DualPlaneComponentAsset {
  const now = new Date().toISOString();
  const name = id.split("/").pop() ?? id;
  const ext = framework === "vue-sfc" ? "vue" : "tsx";
  const lang = framework === "vue-sfc" ? "vue" : "tsx";
  return {
    publicContract: {
      id,
      namespace: "default",
      name,
      displayName: name,
      version: "1.0.0",
      tier: "composite",
      category,
      framework,
      styleSystem: "tailwind",
      summary: `${name} fixture component for hotpath tests.`,
      useCases: ["Hotpath testing"],
      antiPatterns: [],
      visualTags: [category],
      interactionPrimitives: ["hover-lift"],
      motionProfile: { library: "css", intensity: "subtle", supportsReducedMotion: true },
      propsContract: [{ name: "title", type: "string", required: false }],
      events: [],
      slots: [],
      customizableDimensions: [],
      variants: ["default"],
      designTokenRefs: [],
      externalPackageNames: [],
      qualityScore: 90,
      updatedAt: now,
    },
    privateVault: {
      id,
      namespace: "default",
      sourceFiles: [
        {
          relativePath: `${name}.${ext}`,
          language: lang,
          role: "entry",
          content: framework === "vue-sfc"
            ? "<template><div>{{ title }}</div></template><script setup lang=\"ts\">defineProps<{ title?: string }>()</script>"
            : `export function ${name.replaceAll(/[^a-zA-Z0-9]/g, "")}() { return <div />; }`,
        },
      ],
      entryFile: `${name}.${ext}`,
      exports: [name],
      internalDeps: [],
      externalDeps: {},
      extensionGuide: {
        safeMutationPoints: [],
        invariants: [],
        compositionTips: [],
        stateHooks: [],
      },
      examples: [],
      provenance: {
        originType: "proprietary",
        sourceRepo: "uiux-test",
        license: "MIT",
      },
      contentHash: `hash-${id}-${now}`,
      updatedAt: now,
    },
    embeddingText: `${name} ${category}`,
  };
}

describe("bundler case-insensitive closing tag escaping", () => {
  it("escapes uppercase </SCRIPT> and </STYLE> across main bundle and host inline scripts/styles", async () => {
    const output: SynthesizedUiOutput = {
      title: "Escape Check",
      designRationale: "Verify closing tag breakout immunity.",
      usedCapabilities: [],
      css: '.box::after { content: "CSS_BEFORE</STYLE>CSS_AFTER"; }',
      appModuleTs: `export function mountApp(root: HTMLElement) { root.textContent = "MOD_BEFORE</SCRIPT>MOD_AFTER"; }`,
    };
    const bundle = await compileHostedPreviewBundle(output, null, {
      host: {
        modules: new Map(),
        css: "",
        inlineScripts: [`console.log("INLINE_BEFORE</SCRIPT>INLINE_AFTER");`],
        tailwindStyles: [`@theme { --x: "TW_BEFORE</STYLE>TW_AFTER"; }`],
      },
    });

    const scriptBodies = [...bundle.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1] ?? "");
    const styleBodies = [...bundle.html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? "");
    expect(scriptBodies.length).toBeGreaterThanOrEqual(2);
    expect(styleBodies.length).toBeGreaterThanOrEqual(2);
    const allScripts = scriptBodies.join("\n");
    const allStyles = styleBodies.join("\n");
    expect(allScripts).toContain("MOD_BEFORE");
    expect(allScripts).toContain("MOD_AFTER");
    expect(allScripts).toContain("INLINE_BEFORE");
    expect(allScripts).toContain("INLINE_AFTER");
    expect(allStyles).toContain("TW_BEFORE");
    expect(allStyles).toContain("TW_AFTER");
    for (const body of scriptBodies) {
      expect(body).not.toMatch(/<\/script/i);
    }
    for (const body of styleBodies) {
      expect(body).not.toMatch(/<\/style/i);
    }
  });
});

describe("compat-solver lazy pool lookup", () => {
  it("skips full-catalog pool queries when there is no framework mismatch and filters by category/framework when needed", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestComponentDirectory({
        sourceDir: fixturesComponentsDir,
        tokensFile: fixturesTokensFile,
        namespace: "default",
        store,
        enricher: new HeuristicComponentEnricher(),
      });
      store.upsertDualPlaneAsset(makeAsset("test/vue-feature", "vue-sfc", "feature-showcase"));

      const spy = vi.spyOn(store, "listPublicContractsByFilter");

      // (a) Explicit compatible componentIds: 0 pool queries.
      const explicitBlueprint = UiBlueprintSchema.parse({
        blueprintVersion: "1.0",
        title: "Explicit Compatible",
        intentSummary: "Test explicit compatible selection.",
        targetFramework: "react-tsx",
        layoutArchetype: "landing",
        nodes: [{
          nodeId: "node-spotlight-bento",
          region: "grid",
          strategy: "reuse",
          componentId: "spotlight-bento",
          title: "Spotlight Bento",
          summary: "Bento grid.",
          rationale: "Fits grid.",
        }],
      });
      resolveBlueprintCompatibility({
        blueprint: explicitBlueprint,
        namespace: "default",
        deliveryMode: "hosted-bundle",
        explicitComponentIds: new Set(["spotlight-bento"]),
        store,
      });
      expect(spy).toHaveBeenCalledTimes(0);

      // (b) Implicit planned nodes already matching targetFramework: 0 pool queries.
      resolveBlueprintCompatibility({
        blueprint: explicitBlueprint,
        namespace: "default",
        deliveryMode: "hosted-bundle",
        explicitComponentIds: new Set(),
        store,
      });
      expect(spy).toHaveBeenCalledTimes(0);

      // (c) Implicit framework mismatch resolves same-category replacement with targeted filter.
      const mismatchBlueprint = UiBlueprintSchema.parse({
        blueprintVersion: "1.0",
        title: "Mismatch Replacement",
        intentSummary: "Replace mismatched vue-sfc node with react-tsx equivalent.",
        targetFramework: "react-tsx",
        layoutArchetype: "landing",
        nodes: [{
          nodeId: "node-test/vue-feature",
          region: "grid",
          strategy: "reuse",
          componentId: "test/vue-feature",
          title: "Vue Feature",
          summary: "Mismatched node.",
          rationale: "Needs replacement.",
        }],
      });
      const solved = resolveBlueprintCompatibility({
        blueprint: mismatchBlueprint,
        namespace: "default",
        deliveryMode: "hosted-bundle",
        explicitComponentIds: new Set(),
        store,
      });
      expect(solved.blueprint.nodes[0]?.componentId).toBe("spotlight-bento");
      expect(solved.resolution.replacedNodes).toHaveLength(1);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith("default", {
        framework: "react-tsx",
        category: "feature-showcase",
      });
    } finally {
      store.close();
    }
  });
});

describe("SqliteRegistryStore.getTaxonomy caching and invalidation", () => {
  it("caches taxonomy, isolates mutations on returned objects, and invalidates on local or cross-connection writes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uiux-taxonomy-cache-"));
    const dbPath = path.join(dir, "registry.sqlite");
    const storeA = new SqliteRegistryStore(dbPath);
    const storeB = new SqliteRegistryStore(dbPath);
    try {
      await ingestComponentDirectory({
        sourceDir: fixturesComponentsDir,
        tokensFile: fixturesTokensFile,
        namespace: "default",
        store: storeA,
        enricher: new HeuristicComponentEnricher(),
      });

      const parseSpy = vi.spyOn(TaxonomyResponseSchema, "parse");
      const first = storeA.getTaxonomy("default");
      expect(first.totalCapabilities).toBe(5);
      expect(parseSpy).toHaveBeenCalledTimes(1);
      // Mutate returned object; must not corrupt cached taxonomy.
      first.categories.push({ name: "injected-category", count: 999 });
      first.tokenDomains.push("motion");

      const second = storeA.getTaxonomy("default");
      expect(second.categories.some((c) => c.name === "injected-category")).toBe(false);
      // Cache hit must not re-parse.
      expect(parseSpy).toHaveBeenCalledTimes(1);

      // Same-connection upsert invalidates immediately.
      storeA.upsertDualPlaneAsset(makeAsset("test/local-added", "react-tsx", "cards"));
      expect(storeA.getTaxonomy("default").totalCapabilities).toBe(6);
      expect(parseSpy).toHaveBeenCalledTimes(2);

      // Same-connection remove invalidates immediately.
      storeA.removeComponents("default", ["test/local-added"]);
      expect(storeA.getTaxonomy("default").totalCapabilities).toBe(5);
      expect(parseSpy).toHaveBeenCalledTimes(3);

      // Same-connection token update invalidates immediately.
      const existingTokens = storeA.getDesignTokens("default")!;
      expect(storeA.getTaxonomy("tok-local").tokenDomains).toEqual([]);
      storeA.upsertDesignTokens({
        ...existingTokens,
        namespace: "tok-local",
        updatedAt: new Date().toISOString(),
      });
      expect(storeA.getTaxonomy("tok-local").tokenDomains).toHaveLength(6);

      // Cross-connection write (storeB) invalidates storeA's cache via PRAGMA data_version.
      storeB.upsertDualPlaneAsset(makeAsset("test/cross-conn-added", "react-tsx", "cards"));
      expect(storeA.getTaxonomy("default").totalCapabilities).toBe(6);

      expect(storeA.getTaxonomy("tok-cross").tokenDomains).toEqual([]);
      storeB.upsertDesignTokens({
        ...existingTokens,
        namespace: "tok-cross",
        updatedAt: new Date().toISOString(),
      });
      expect(storeA.getTaxonomy("tok-cross").tokenDomains).toHaveLength(6);

      storeB.removeComponents("default", ["test/cross-conn-added"]);
      expect(storeA.getTaxonomy("default").totalCapabilities).toBe(5);
      parseSpy.mockRestore();
    } finally {
      storeA.close();
      storeB.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
