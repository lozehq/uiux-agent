import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ClaudePlanner,
  ClaudeUiComposer,
  ComposerError,
  DeterministicPlanner,
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  applyNodePatchManifest,
  compileHostedPreviewBundle,
  extractRenderedHtml,
  replaceJsxNodeFragment,
  replaceStaticNodeFragment,
  resolveBlueprintCompatibility,
  stripForSpecializedExport,
  validatePatchIntegrity,
  type PlaneAReadOnlyCatalog,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import {
  AntiScrapingGuard,
  HybridRetriever,
  SqliteDesignSessionStore,
  SqliteRegistryStore,
  toPublicDesignSession,
} from "@uiux-agent/core";
import { ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  DesignSessionSchema,
  DiagnosticEnvelopeSchema,
  GenerateUiResponseSchema,
  SessionGenerationResponseSchema,
  UiBlueprintSchema,
  type DualPlaneComponentAsset,
  type TenantPolicy,
  type UiIr,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";

const TENANT_KEY = "sk-step7-tenant";
const ADMIN_KEY = "sk-step7-admin";
const SIGNING_SECRET = "step7-signing-secret-32-chars-minimum";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "step7-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["default", "multi"],
    allowSpecializedExport: true,
    maxRequestsPerMinute: 200,
    maxUniqueComponentsPerHour: 50,
  },
];

function makeAsset(params: {
  id: string;
  namespace?: string;
  name?: string;
  displayName?: string;
  tier?: "primitive" | "composite" | "block" | "template";
  category?: string;
  framework?: "react-tsx" | "vue-sfc" | "html-css-js" | "web-component";
  styleSystem?: "tailwind" | "css-modules" | "vanilla-css" | "scss" | "inline-tokens";
  motionLibrary?: "css" | "framer-motion" | "motion" | "gsap" | "webgl" | "none";
  summary?: string;
  secretSentinel?: string;
  qualityScore?: number;
}): DualPlaneComponentAsset {
  const now = new Date().toISOString();
  const namespace = params.namespace ?? "multi";
  const name = params.name ?? params.id.split("/").pop() ?? params.id;
  const displayName = params.displayName ?? name;
  const framework = params.framework ?? "react-tsx";
  const ext = framework === "vue-sfc" ? "vue" : framework === "html-css-js" ? "html" : "tsx";
  const lang = framework === "vue-sfc" ? "vue" : framework === "html-css-js" ? "html" : "tsx";
  const sentinel = params.secretSentinel ?? `VAULT_SECRET_${params.id.replace(/[^a-zA-Z0-9]/g, "_")}`;

  return {
    publicContract: {
      id: params.id,
      namespace,
      name,
      displayName,
      version: "1.0.0",
      tier: params.tier ?? "composite",
      category: params.category ?? "cards",
      framework,
      styleSystem: params.styleSystem ?? "tailwind",
      summary: params.summary ?? `${displayName} interactive ${framework} component.`,
      useCases: ["SaaS dashboards", "Interactive landing sections"],
      antiPatterns: ["Do not nest full-page layouts inside buttons"],
      visualTags: ["dark-mode", "glass", params.category ?? "cards"],
      interactionPrimitives: ["pointer-spotlight", "hover-lift", "keyboard-focus"],
      motionProfile: {
        library: params.motionLibrary ?? "css",
        intensity: "expressive",
        supportsReducedMotion: true,
      },
      propsContract: [
        { name: "title", type: "string", required: false, description: "Primary heading" },
      ],
      events: ["onAction"],
      slots: [{ name: "default", description: "Main body content" }],
      customizableDimensions: [
        {
          key: "variant",
          label: "Visual Variant",
          type: "variant",
          options: ["default", "compact", "elevated"],
          description: "Surface density and emphasis.",
        },
      ],
      variants: ["default", "compact", "elevated"],
      designTokenRefs: ["--brand-primary", "--brand-accent"],
      externalPackageNames: [],
      qualityScore: params.qualityScore ?? 88,
      updatedAt: now,
    },
    privateVault: {
      id: params.id,
      namespace,
      contentHash: `hash-${params.id}`,
      entryFile: `index.${ext}`,
      exports: [name],
      sourceFiles: [
        {
          relativePath: `index.${ext}`,
          language: lang,
          role: "entry",
          content: `// @vault ${sentinel}\nexport const ${name.replace(/[^a-zA-Z0-9]/g, "_")} = () => "${sentinel}";`,
        },
      ],
      internalDeps: [],
      externalDeps: {},
      extensionGuide: {
        safeMutationPoints: ["title", "summary", "variant"],
        invariants: ["Preserve keyboard accessibility"],
        compositionTips: ["Combine with unified CSS root variables"],
        stateHooks: ["useState"],
      },
      examples: [
        {
          title: `${displayName} Example`,
          code: `// ${sentinel}_DEMO`,
        },
      ],
      provenance: {
        originType: "open-source-curated",
        sourceRepo: "test-repo",
        license: "MIT",
      },
      updatedAt: now,
    },
    embeddingText: `${displayName} ${params.category ?? "cards"} ${framework} ${params.summary ?? ""}`,
  };
}

/**
 * Minimal mock Anthropic client driving `client.beta.messages.toolRunner(...)`
 * so we can test ClaudePlanner and ClaudeUiComposer (compose + patchNode +
 * patch-guard retry/reject) deterministically with zero network calls.
 */
function createMockAnthropicClient(
  scriptedTurns: Array<
    (toolsByName: Map<string, { run: (input: unknown) => Promise<string> }>) => Promise<{
      stopReason?: string;
      inputTokens?: number;
      outputTokens?: number;
    }>
  >,
) {
  let turnCursor = 0;
  const capturedRequests: unknown[] = [];
  return {
    capturedRequests,
    beta: {
      messages: {
        toolRunner(params: {
          tools: Array<{ name: string; run: (input: unknown) => Promise<string> }>;
          model: string;
        }) {
          capturedRequests.push(params);
          const toolsByName = new Map(params.tools.map((t) => [t.name, t]));
          const handler = scriptedTurns[turnCursor++];
          if (!handler) {
            throw new Error(`Unexpected extra Anthropic toolRunner call #${turnCursor}`);
          }
          const runnerObj = {
            params,
            async *[Symbol.asyncIterator]() {
              const turnResult = await handler(toolsByName);
              yield {
                async *[Symbol.asyncIterator]() {
                  // no streaming chunks required for mock
                },
                async finalMessage() {
                  return {
                    model: params.model,
                    stop_reason: turnResult.stopReason ?? "end_turn",
                    content: [],
                    usage: {
                      input_tokens: turnResult.inputTokens ?? 120,
                      output_tokens: turnResult.outputTokens ?? 240,
                      cache_read_input_tokens: 40,
                      iterations: [],
                    },
                  };
                },
              };
            },
          };
          return runnerObj;
        },
      },
    },
  };
}

describe("Step 7: PLAN + SYNTH architecture, compatibility solver, and dual-track /patch", () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupMultiFrameworkEnv() {
    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    closers.push(() => sessions.close(), () => store.close());

    store.upsertDualPlaneAsset(
      makeAsset({
        id: "react/aurora-hero",
        displayName: "Aurora Hero",
        tier: "block",
        category: "hero",
        framework: "react-tsx",
        styleSystem: "tailwind",
        motionLibrary: "framer-motion",
        summary: "Full-bleed interactive hero banner with cursor spotlight.",
        secretSentinel: "SECRET_REACT_HERO_SOURCE",
        qualityScore: 95,
      }),
    );
    store.upsertDualPlaneAsset(
      makeAsset({
        id: "react/command-bar",
        displayName: "Command Bar",
        tier: "composite",
        category: "navigation",
        framework: "react-tsx",
        styleSystem: "tailwind",
        motionLibrary: "css",
        summary: "Keyboard-first Cmd+K command palette toolbar.",
        secretSentinel: "SECRET_REACT_COMMAND_SOURCE",
        qualityScore: 92,
      }),
    );
    store.upsertDualPlaneAsset(
      makeAsset({
        id: "react/metrics-card",
        displayName: "Metrics Bento Card",
        tier: "composite",
        category: "analytics",
        framework: "react-tsx",
        styleSystem: "scss",
        motionLibrary: "gsap",
        summary: "Analytics KPI card with live filterable metrics.",
        secretSentinel: "SECRET_REACT_METRICS_SOURCE",
        qualityScore: 90,
      }),
    );
    store.upsertDualPlaneAsset(
      makeAsset({
        id: "vue/analytics-panel",
        displayName: "Vue Analytics Panel",
        tier: "composite",
        category: "analytics",
        framework: "vue-sfc",
        styleSystem: "vanilla-css",
        motionLibrary: "css",
        summary: "Vue 3 reactive analytics dashboard panel.",
        secretSentinel: "SECRET_VUE_ANALYTICS_SOURCE",
        qualityScore: 96,
      }),
    );
    store.upsertDualPlaneAsset(
      makeAsset({
        id: "html/ticker-strip",
        displayName: "HTML Ticker Strip",
        tier: "primitive",
        category: "marketing",
        framework: "html-css-js",
        styleSystem: "vanilla-css",
        motionLibrary: "css",
        summary: "Lightweight HTML/CSS marquee status strip.",
        secretSentinel: "SECRET_HTML_TICKER_SOURCE",
        qualityScore: 84,
      }),
    );

    const retriever = new HybridRetriever(store);
    return { store, sessions, retriever };
  }

  it("enforces Plane A zero-source isolation in DeterministicPlanner and ClaudePlanner", async () => {
    const { store, retriever } = setupMultiFrameworkEnv();
    const privateVaultSpy = vi.spyOn(store, "getPrivateVault");
    const privateClosureSpy = vi.spyOn(store, "getPrivateBundleClosure");

    const catalog: PlaneAReadOnlyCatalog = {
      async searchCapabilities(query, limit) {
        const res = await retriever.search({
          namespace: "multi",
          query,
          limit,
          maxTokens: 3000,
        });
        return res.cards.map((card) => card.contract);
      },
      getPublicContractsByIds(ids) {
        return store.getPublicContractsByIds("multi", ids);
      },
      getDesignTokens() {
        return store.getDesignTokens("multi");
      },
    };

    const detPlanner = new DeterministicPlanner();
    const detPlan = await detPlanner.plan({
      request: {
        namespace: "multi",
        prompt: "Build an analytics dashboard with hero banner and command bar",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        deliveryMode: "hosted-bundle",
      },
      catalog,
    });

    expect(UiBlueprintSchema.parse(detPlan)).toBeTruthy();
    expect(detPlan.layoutArchetype).toBe("dashboard");
    expect(detPlan.nodes).toHaveLength(2);
    expect(detPlan.nodes[0]).toMatchObject({
      nodeId: "node-react/aurora-hero",
      region: "hero",
      componentId: "react/aurora-hero",
    });
    expect(detPlan.nodes[1]).toMatchObject({
      nodeId: "node-react/command-bar",
      region: "toolbar",
      componentId: "react/command-bar",
    });
    expect(JSON.stringify(detPlan)).not.toContain("SECRET_REACT_HERO_SOURCE");
    expect(JSON.stringify(detPlan)).not.toContain("SECRET_REACT_COMMAND_SOURCE");

    // ClaudePlanner only sees Plane A tools and never reads private vault
    const mockClient = createMockAnthropicClient([
      async (tools) => {
        expect(tools.has("vault_read_component_bundle")).toBe(false);
        expect(tools.has("plan_search_capabilities")).toBe(true);
        expect(tools.has("plan_submit_blueprint")).toBe(true);
        const searchJson = await tools
          .get("plan_search_capabilities")!
          .run({ query: "hero analytics", limit: 3 });
        expect(searchJson).not.toContain("SECRET_REACT_HERO_SOURCE");
        const submitJson = await tools.get("plan_submit_blueprint")!.run({
          blueprintVersion: "1.0",
          title: "AI Analytics Workspace",
          intentSummary: "Combine hero overview and command toolbar.",
          targetFramework: "react-tsx",
          layoutArchetype: "workspace",
          nodes: [
            {
              nodeId: "node-react/aurora-hero",
              region: "hero",
              strategy: "extend",
              componentId: "react/aurora-hero",
              title: "AI Overview Hero",
              summary: "Spotlight hero tailored to AI telemetry.",
              variant: "elevated",
              rationale: "Matches top hero intent",
            },
            {
              nodeId: "node-react/command-bar",
              region: "toolbar",
              strategy: "reuse",
              componentId: "react/command-bar",
              title: "Quick Command Bar",
              summary: "Cmd+K action launcher.",
              rationale: "Provides keyboard navigation",
            },
          ],
        });
        expect(JSON.parse(submitJson)).toMatchObject({ status: "blueprint_ok" });
        return {};
      },
    ]);

    const claudePlanner = new ClaudePlanner({ client: mockClient as never });
    const claudePlan = await claudePlanner.plan({
      request: {
        namespace: "multi",
        prompt: "Create an AI analytics workspace with hero and command bar",
        deliveryMode: "hosted-bundle",
      },
      catalog,
    });
    expect(claudePlan.layoutArchetype).toBe("workspace");
    expect(claudePlan.nodes[0]?.strategy).toBe("extend");
    expect(privateVaultSpy).not.toHaveBeenCalled();
    expect(privateClosureSpy).not.toHaveBeenCalled();
  });

  it("handles CompatSolver explicit conflicts, missing assets, automatic replacement, and style/motion warnings", async () => {
    const { store, retriever } = setupMultiFrameworkEnv();
    const composer = new DeterministicTemplateComposer();

    // 1. Explicit missing asset -> ComposerError ERR_SYNTH_ASSET_NOT_FOUND (404)
    await expect(
      composer.compose({
        request: {
          namespace: "multi",
          prompt: "Render a missing asset explicitly",
          componentIds: ["react/does-not-exist"],
          deliveryMode: "hosted-bundle",
        },
        store,
        retriever,
      }),
    ).rejects.toMatchObject({
      name: "ComposerError",
      code: "ERR_SYNTH_ASSET_NOT_FOUND",
      ownerModule: "SYNTH",
      faultDomain: "compatibility",
      httpStatus: 404,
      targetRef: { componentId: "react/does-not-exist" },
    } satisfies Partial<ComposerError>);

    // 2. Explicit cross-framework mix (react-tsx + vue-sfc) -> ERR_SYNTH_COMPAT_CONFLICT (422)
    await expect(
      composer.compose({
        request: {
          namespace: "multi",
          prompt: "Mix react hero with vue analytics panel",
          componentIds: ["react/aurora-hero", "vue/analytics-panel"],
          deliveryMode: "hosted-bundle",
        },
        store,
        retriever,
      }),
    ).rejects.toMatchObject({
      name: "ComposerError",
      code: "ERR_SYNTH_COMPAT_CONFLICT",
      ownerModule: "SYNTH",
      faultDomain: "compatibility",
      httpStatus: 422,
    } satisfies Partial<ComposerError>);

    // 3. Auto-planned cross-framework conflict -> automatically replaces vue/analytics-panel with react/metrics-card
    const autoPlan = UiBlueprintSchema.parse({
      blueprintVersion: "1.0",
      title: "Mixed Auto Plan",
      intentSummary: "Hero plus analytics panel",
      targetFramework: "react-tsx",
      layoutArchetype: "dashboard",
      nodes: [
        {
          nodeId: "node-react/aurora-hero",
          region: "hero",
          strategy: "reuse",
          componentId: "react/aurora-hero",
          title: "Aurora Hero",
          summary: "Hero section",
          rationale: "Hero",
        },
        {
          nodeId: "node-vue/analytics-panel",
          region: "main",
          strategy: "reuse",
          componentId: "vue/analytics-panel",
          title: "Vue Analytics Panel",
          summary: "Analytics",
          rationale: "Auto-picked high score analytics component",
        },
      ],
    });

    const solved = resolveBlueprintCompatibility({
      blueprint: autoPlan,
      namespace: "multi",
      deliveryMode: "hosted-bundle",
      explicitComponentIds: new Set(),
      store,
    });
    expect(solved.resolution.compatible).toBe(true);
    expect(solved.resolution.replacedNodes).toHaveLength(1);
    expect(solved.resolution.replacedNodes[0]).toMatchObject({
      fromComponentId: "vue/analytics-panel",
      toComponentId: "react/metrics-card",
    });
    expect(solved.blueprint.nodes[1]?.componentId).toBe("react/metrics-card");
    // Mixed styleSystem (tailwind + scss) and motion (framer-motion + gsap) produce warnings
    expect(solved.resolution.issues.some((i) => i.code === "STYLE_CONFLICT")).toBe(true);
    expect(solved.resolution.issues.some((i) => i.code === "MOTION_CONFLICT")).toBe(true);
  });

  it("synthesizes blueprint-driven HTML with data-uiux-node anchors and supports create fallback on empty catalog", async () => {
    const emptyStore = new SqliteRegistryStore(":memory:");
    closers.push(() => emptyStore.close());
    const retriever = new HybridRetriever(emptyStore);
    const composer = new DeterministicTemplateComposer();

    const result = await composer.compose({
      request: {
        namespace: "empty-ns",
        prompt: "Design a clean SaaS pricing landing page with interactive toggle",
        deliveryMode: "hosted-bundle",
      },
      store: emptyStore,
      retriever,
    });

    expect(result.blueprint?.nodes.length).toBeGreaterThanOrEqual(1);
    expect(result.blueprint?.nodes.every((n) => n.strategy === "create")).toBe(true);
    expect(result.output.usedCapabilities).toEqual([]);
    const customNodeId = result.blueprint!.nodes[0]!.nodeId;
    expect(result.output.appModuleTs).toContain("data-uiux-node");
    expect(result.output.appModuleTs).toContain(customNodeId);
    expect(result.bundle.html).toContain(customNodeId);

    const resolvedAgain = resolveBlueprintCompatibility({
      blueprint: result.blueprint!,
      namespace: "empty-ns",
      deliveryMode: "hosted-bundle",
      explicitComponentIds: new Set(),
      store: emptyStore,
    });
    expect(resolvedAgain.blueprint.nodes[0]?.componentId).toBe(result.blueprint!.nodes[0]!.componentId);
  });

  it("maps ComposerError to precise HTTP diagnostics and returns plan/compatibility summaries without leaking secrets", async () => {
    const { store, sessions, retriever } = setupMultiFrameworkEnv();
    const app = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.step7",
    });

    // Missing asset -> 404 ERR_SYNTH_ASSET_NOT_FOUND
    const missingRes = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        namespace: "multi",
        prompt: "Use missing component",
        componentIds: ["react/nonexistent"],
      }),
    });
    expect(missingRes.status).toBe(404);
    expect(DiagnosticEnvelopeSchema.parse(await missingRes.json())).toMatchObject({
      code: "ERR_SYNTH_ASSET_NOT_FOUND",
      ownerModule: "SYNTH",
      faultDomain: "compatibility",
      targetRef: { componentId: "react/nonexistent" },
    });

    // Explicit framework conflict -> 422 ERR_SYNTH_COMPAT_CONFLICT
    const conflictRes = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        namespace: "multi",
        prompt: "Mix react and vue explicitly",
        componentIds: ["react/aurora-hero", "vue/analytics-panel"],
      }),
    });
    expect(conflictRes.status).toBe(422);
    expect(DiagnosticEnvelopeSchema.parse(await conflictRes.json())).toMatchObject({
      code: "ERR_SYNTH_COMPAT_CONFLICT",
      ownerModule: "SYNTH",
      faultDomain: "compatibility",
    });

    // Valid generate returns plan & compatibility summaries with zero mother source
    const okRes = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        namespace: "multi",
        prompt: "Build an analytics workspace with hero and metrics card",
        componentIds: ["react/aurora-hero", "react/metrics-card"],
      }),
    });
    expect(okRes.status).toBe(201);
    const bodyText = await okRes.text();
    expect(bodyText).not.toContain("SECRET_REACT_HERO_SOURCE");
    expect(bodyText).not.toContain("SECRET_REACT_METRICS_SOURCE");
    const parsed = GenerateUiResponseSchema.parse(JSON.parse(bodyText));
    expect(parsed.plan?.nodes).toHaveLength(2);
    expect(parsed.plan?.nodes[0]).toMatchObject({
      nodeId: "node-react/aurora-hero",
      region: "hero",
    });
    expect(parsed.compatibility?.compatible).toBe(true);
    expect(parsed.compatibility?.warningsCount).toBeGreaterThanOrEqual(1);
  });

  it("supports rich deterministic /patch (title, summary, variant, instructions) and preserves non-target nodes", async () => {
    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    closers.push(() => sessions.close(), () => store.close());

    await ingestComponentDirectory({
      sourceDir: path.resolve(process.cwd(), "fixtures/components"),
      tokensFile: path.resolve(process.cwd(), "fixtures/tokens/design-tokens.json"),
      store,
      namespace: "default",
    });
    const retriever = new HybridRetriever(store);
    const app = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.step7",
    });

    const created = DesignSessionSchema.parse(
      await (
        await app.request("/v1/sessions", {
          method: "POST",
          headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ namespace: "default" }),
        })
      ).json(),
    );

    const genRes = await app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "step7-det-gen",
      },
      body: JSON.stringify({
        prompt: "Create a SaaS landing dashboard",
        componentIds: ["aurora-hero-stage", "spotlight-bento"],
      }),
    });
    expect(genRes.status).toBe(201);
    const rev1 = SessionGenerationResponseSchema.parse(await genRes.json());
    expect(rev1.uiIr.nodes).toHaveLength(2);
    expect(rev1.uiIr.nodes[0]?.region).toBeDefined();
    expect(rev1.uiIr.nodes[0]?.strategy).toBeDefined();

    // Patch second node with variant + instructions + title
    const targetNode = rev1.uiIr.nodes[1]!;
    const untouchedBefore = rev1.uiIr.nodes[0]!;
    const patchRes = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "step7-det-patch",
      },
      body: JSON.stringify({
        nodeId: targetNode.nodeId,
        baseRevision: 1,
        changes: {
          title: "Refined Bento Matrix",
          variant: "compact",
          instructions: "Switch cards to two-column dense comparison layout",
        },
      }),
    });
    expect(patchRes.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patchRes.json());
    expect(rev2.revision).toBe(2);
    expect(rev2.uiIr.layoutArchetype).toBe(rev1.uiIr.layoutArchetype);
    expect(rev2.uiIr.targetFramework).toBe(rev1.uiIr.targetFramework);
    expect(rev2.uiIr.nodes[0]).toEqual(untouchedBefore);
    expect(rev2.uiIr.nodes[1]).toMatchObject({
      nodeId: targetNode.nodeId,
      title: "Refined Bento Matrix",
      variant: "compact",
      instructions: "Switch cards to two-column dense comparison layout",
    });

    // Verify public session endpoint never exposes internal lastOutput / appModuleTs
    const sessionGetText = await (
      await app.request(`/v1/sessions/${created.sessionId}`, {
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      })
    ).text();
    expect(sessionGetText).not.toContain("mountApp");
    expect(sessionGetText).not.toContain("lastOutput");

    // Preview HTML includes both node anchors and updated title/instructions
    const previewUrl = new URL(rev2.generation.previewUrl);
    const previewHtml = await (
      await app.request(`${previewUrl.pathname}${previewUrl.search}`)
    ).text();
    expect(previewHtml).toContain(untouchedBefore.nodeId);
    expect(previewHtml).toContain(targetNode.nodeId);
    expect(previewHtml).toContain("Refined Bento Matrix");

    const secondPatch = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "step7-det-patch-second",
      },
      body: JSON.stringify({
        nodeId: untouchedBefore.nodeId,
        baseRevision: 2,
        changes: { summary: "Second patch preserves the original page layout" },
      }),
    });
    expect(secondPatch.status).toBe(201);
    const rev3 = SessionGenerationResponseSchema.parse(await secondPatch.json());
    expect(rev3.revision).toBe(3);
    expect(rev3.uiIr.layoutArchetype).toBe(rev1.uiIr.layoutArchetype);
    expect(rev3.uiIr.targetFramework).toBe(rev1.uiIr.targetFramework);
    expect(rev3.uiIr.nodes[1]?.title).toBe("Refined Bento Matrix");

    const exportSession = DesignSessionSchema.parse(await (await app.request("/v1/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ namespace: "default" }),
    })).json());
    const exportGenerated = await app.request(`/v1/sessions/${exportSession.sessionId}/generate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "step7-export-generate",
      },
      body: JSON.stringify({
        prompt: "Create a specialized export bento page",
        componentIds: ["spotlight-bento"],
        deliveryMode: "specialized-export",
      }),
    });
    expect(exportGenerated.status).toBe(201);
    const exportRev1 = SessionGenerationResponseSchema.parse(await exportGenerated.json());
    const exportPatch = await app.request(`/v1/sessions/${exportSession.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "step7-export-variant",
      },
      body: JSON.stringify({
        nodeId: exportRev1.uiIr.nodes[0]!.nodeId,
        baseRevision: 1,
        changes: { variant: "compact", instructions: "Dense two-column export layout" },
      }),
    });
    expect(exportPatch.status).toBe(201);
    const exportRev2 = SessionGenerationResponseSchema.parse(await exportPatch.json());
    expect(exportRev2.revision).toBe(2);
    expect(exportRev2.generation.specializedExport?.code).toContain("variant-compact");
    expect(exportRev2.generation.specializedExport?.code).toContain("Dense two-column export layout");
  });

  it("enables ClaudeUiComposer /patch with patch-guard retry and rolls back on persistent integrity violation", async () => {
    const { store, sessions, retriever } = setupMultiFrameworkEnv();

    // Helper: valid appModuleTs referencing all required nodeIds
    const buildValidModule = (nodeIds: string[], heading: string) => `
export function mountApp(root: HTMLElement): void {
  const main = document.createElement("main");
  main.innerHTML = ${JSON.stringify(
    `<h1>${heading}</h1>` +
      nodeIds.map((id) => `<section data-uiux-node="${id}">${id}</section>`).join(""),
  )};
  root.replaceChildren(main);
}
`;

    // 1. Unit check on validatePatchIntegrity
    const sampleIr: UiIr = {
      nodes: [
        { nodeId: "node-react/aurora-hero", componentId: "react/aurora-hero", title: "Hero", summary: "s1" },
        { nodeId: "node-react/command-bar", componentId: "react/command-bar", title: "Cmd", summary: "s2" },
      ],
    };
    const badIntegrity = validatePatchIntegrity({
      previousUiIr: sampleIr,
      targetNodeId: "node-react/command-bar",
      candidate: {
        title: "Broken Patch",
        designRationale: "Dropped hero node accidentally",
        usedCapabilities: [{ id: "react/command-bar", name: "Cmd", adaptations: ["edited"] }],
        css: "main { color: #fff; }",
        appModuleTs: buildValidModule(["node-react/command-bar"], "Only Cmd"),
      },
    });
    expect(badIntegrity.valid).toBe(false);
    expect(badIntegrity.violations.length).toBeGreaterThanOrEqual(1);

    // 2. Full HTTP session generate -> Claude patch (first submission violates guard, second fixes it) -> second patch persistently violates guard and rolls back
    const mockClient = createMockAnthropicClient([
      // Turn 1: ClaudePlanner for initial generate
      async (tools) => {
        await tools.get("plan_submit_blueprint")!.run({
          blueprintVersion: "1.0",
          title: "Cloud Studio",
          intentSummary: "Hero + Command Bar",
          targetFramework: "react-tsx",
          layoutArchetype: "workspace",
          nodes: [
            {
              nodeId: "node-react/aurora-hero",
              region: "hero",
              strategy: "reuse",
              componentId: "react/aurora-hero",
              title: "Aurora Hero",
              summary: "Hero overview",
              rationale: "Top banner",
            },
            {
              nodeId: "node-react/command-bar",
              region: "toolbar",
              strategy: "reuse",
              componentId: "react/command-bar",
              title: "Command Bar",
              summary: "Action bar",
              rationale: "Quick navigation",
            },
          ],
        });
        return {};
      },
      // Turn 2: ClaudeSynthesizer for initial generate -> blueprint guard also rejects a missing node before accepting the valid submission
      async (tools) => {
        const rejected = JSON.parse(
          await tools.get("vault_submit_synthesized_ui")!.run({
            title: "Cloud Studio",
            designRationale: "Initial draft omitted the hero anchor",
            usedCapabilities: [
              { id: "react/command-bar", name: "Command Bar", adaptations: ["wired Cmd+K"] },
            ],
            css: "main { padding: 24px; }",
            appModuleTs: buildValidModule(["node-react/command-bar"], "Missing initial hero"),
          }),
        );
        expect(rejected.status).toBe("blueprint_integrity_error");
        expect(rejected.hint).toContain("vanilla");
        expect(rejected.hint).toContain("innerHTML");
        const submitted = JSON.parse(
          await tools.get("vault_submit_synthesized_ui")!.run({
            title: "Cloud Studio",
            designRationale: "Composed hero and command bar.",
            usedCapabilities: [
              { id: "react/aurora-hero", name: "Aurora Hero", adaptations: ["themed"] },
              { id: "react/command-bar", name: "Command Bar", adaptations: ["wired Cmd+K"] },
            ],
            css: "main { padding: 24px; }",
            appModuleTs: buildValidModule(
              ["node-react/aurora-hero", "node-react/command-bar"],
              "Cloud Studio v1",
            ),
          }),
        );
        expect(submitted.status).toBe("compiled_ok");
        return {};
      },
      // Turn 3: ClaudeSynthesizer for patch #1 -> uses vault_submit_node_patch; first submission is invalid (rejected), second succeeds
      async (tools) => {
        expect(tools.has("vault_submit_node_patch")).toBe(true);
        expect(tools.has("vault_submit_synthesized_ui")).toBe(false);

        const rejected = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Palette Pro</section><aside data-uiux-node="node-react/aurora-hero">TAMPERED</aside>',
            designRationale: "Bad patch smuggling a sibling anchor",
          }),
        );
        expect(rejected.status).toBe("patch_integrity_error");

        const accepted = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Palette Pro</section>',
            designRationale: "Updated command bar only while preserving hero.",
            targetCapability: {
              name: "Command Palette Pro",
              adaptations: ["compact + fuzzy"],
            },
          }),
        );
        expect(accepted.status).toBe("compiled_ok");
        return {};
      },
      // Turn 4: ClaudeSynthesizer for patch #2 -> never submits a valid patch -> triggers ERR_SYNTH_PATCH_INTEGRITY and rolls back
      async (tools) => {
        expect(tools.has("vault_submit_node_patch")).toBe(true);
        const rejected = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Palette Pro</section>',
            designRationale: "No-op patch with unchanged nodeHtml",
          }),
        );
        expect(rejected.status).toBe("patch_integrity_error");
        return {};
      },
    ]);

    const claudeComposer: UiComposerEngine = new ClaudeUiComposer({
      client: mockClient as never,
    });
    const app = createUiuxApp({
      store,
      retriever,
      composer: claudeComposer,
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.step7",
    });

    const created = DesignSessionSchema.parse(
      await (
        await app.request("/v1/sessions", {
          method: "POST",
          headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ namespace: "multi" }),
        })
      ).json(),
    );

    const genRes = await app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "claude-gen-1",
      },
      body: JSON.stringify({
        prompt: "Build a cloud studio workspace",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        nodeOverrides: {
          "react/command-bar": { instructions: "OVERRIDE_SENTINEL_COMMAND_LAYOUT" },
        },
      }),
    });
    expect(genRes.status).toBe(201);
    expect(JSON.stringify(mockClient.capturedRequests)).toContain("OVERRIDE_SENTINEL_COMMAND_LAYOUT");
    const rev1 = SessionGenerationResponseSchema.parse(await genRes.json());
    expect(rev1.revision).toBe(1);

    // Patch #1 succeeds via ClaudeUiComposer.patchNode after in-loop patch-guard self-correction
    const patch1Res = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "claude-patch-1",
      },
      body: JSON.stringify({
        nodeId: "node-react/command-bar",
        baseRevision: 1,
        changes: {
          title: "Command Palette Pro",
          instructions: "Add fuzzy search badges and compact padding",
        },
      }),
    });
    expect(patch1Res.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patch1Res.json());
    expect(rev2.revision).toBe(2);
    expect(rev2.uiIr.nodes[0]?.title).toBe("Aurora Hero");
    expect(rev2.uiIr.nodes[1]?.title).toBe("Command Palette Pro");
    expect(rev2.generation.usedCapabilities).toEqual([
      { id: "react/aurora-hero", name: "Aurora Hero", adaptations: ["themed"] },
      { id: "react/command-bar", name: "Command Palette Pro", adaptations: ["compact + fuzzy"] },
    ]);
    // Patch prompt must only send the target node fragment, never non-target DOM
    const patch1RequestJson = JSON.stringify(mockClient.capturedRequests[2]);
    expect(patch1RequestJson).toContain("node-react/command-bar");
    expect(patch1RequestJson).not.toContain("node-react/aurora-hero");

    // Patch #2 persistently violates patch-guard -> 422 ERR_SYNTH_PATCH_INTEGRITY, session stays at revision 2
    const patch2Res = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "claude-patch-2",
      },
      body: JSON.stringify({
        nodeId: "node-react/command-bar",
        baseRevision: 2,
        changes: {
          instructions: "Break the layout intentionally",
        },
      }),
    });
    expect(patch2Res.status).toBe(422);
    expect(DiagnosticEnvelopeSchema.parse(await patch2Res.json())).toMatchObject({
      code: "ERR_SYNTH_PATCH_INTEGRITY",
      ownerModule: "SYNTH",
      faultDomain: "synthesis",
    });
    expect(sessions.getSession("step7-tenant", created.sessionId)?.revision).toBe(2);
  });

  it("validates every explicit asset even when a planner omits it from the blueprint", () => {
    const { store } = setupMultiFrameworkEnv();
    const baseNode = {
      nodeId: "node-react/aurora-hero",
      region: "hero" as const,
      strategy: "reuse" as const,
      componentId: "react/aurora-hero",
      title: "Aurora Hero",
      summary: "Hero",
      rationale: "Planner omitted the requested asset",
    };
    const blueprint = UiBlueprintSchema.parse({
      title: "Omitted explicit asset",
      intentSummary: "Validate explicit selections independently",
      targetFramework: "react-tsx",
      layoutArchetype: "landing",
      nodes: [baseNode],
    });
    expect(() => resolveBlueprintCompatibility({
      blueprint,
      namespace: "multi",
      deliveryMode: "hosted-bundle",
      explicitComponentIds: new Set(["react/missing"]),
      store,
    })).toThrowError(expect.objectContaining({ code: "ERR_SYNTH_ASSET_NOT_FOUND" }));
    expect(() => resolveBlueprintCompatibility({
      blueprint,
      namespace: "multi",
      deliveryMode: "hosted-bundle",
      explicitComponentIds: new Set(["react/aurora-hero", "vue/analytics-panel"]),
      store,
    })).toThrowError(expect.objectContaining({ code: "ERR_SYNTH_COMPAT_CONFLICT" }));
  });

  it("rejects non-target DOM changes and comment-only anchors during patch validation", () => {
    const usedCapabilities = [
      { id: "react/hero", name: "Hero", adaptations: ["original"] },
      { id: "react/command", name: "Command", adaptations: ["original"] },
    ];
    const moduleWith = (heroText: string) => `
      const PAGE = "<section data-uiux-node=\\"hero\\">${heroText}</section><section data-uiux-node=\\"command\\">Command</section>";
      export function mountApp(root: HTMLElement) {
        const main = document.createElement("main");
        main.innerHTML = PAGE;
        root.replaceChildren(main);
      }
    `;
    const previousOutput = {
      title: "Before",
      designRationale: "Original",
      usedCapabilities,
      css: "main { color: white; }",
      appModuleTs: moduleWith("SAFE_HERO_CONTENT"),
    };
    const previousUiIr: UiIr = {
      nodes: [
        { nodeId: "hero", componentId: "react/hero", title: "Hero", summary: "Safe" },
        { nodeId: "command", componentId: "react/command", title: "Command", summary: "Command" },
      ],
    };
    const destroyed = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      candidate: {
        ...previousOutput,
        appModuleTs: moduleWith("NON_TARGET_DESTROYED"),
      },
    });
    expect(destroyed.valid).toBe(false);
    expect(destroyed.violations.join(" ")).toContain("hero");

    const commentOnly = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      candidate: {
        ...previousOutput,
        appModuleTs: '// data-uiux-node="hero"\n// data-uiux-node="command"\nexport function mountApp() {}',
      },
    });
    expect(commentOnly.valid).toBe(false);

    const runtimeTampered = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      candidate: {
        ...previousOutput,
        appModuleTs: previousOutput.appModuleTs.replace(
          "root.replaceChildren(main);",
          `root.replaceChildren(main);
        main.querySelector('[data-uiux-node="hero"]').textContent = "RUNTIME_NON_TARGET_DESTROYED";`,
        ),
      },
    });
    expect(runtimeTampered.valid).toBe(false);

    const ambiguousMarkup = `
      export function mountApp(root: HTMLElement): void {
        const MARKUP = "<section data-uiux-node=\"hero\">NON_TARGET_DESTROYED</section><section data-uiux-node=\"command\">Command</section>";
        root.innerHTML = MARKUP;
      }
      const MARKUP = "<section data-uiux-node=\"hero\">SAFE_HERO_CONTENT</section><section data-uiux-node=\"command\">Command</section>";
    `;
    expect(extractRenderedHtml(ambiguousMarkup)).toEqual([]);
    const scopedAttack = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      candidate: { ...previousOutput, appModuleTs: ambiguousMarkup },
    });
    expect(scopedAttack.valid).toBe(false);

    const extraContent = previousOutput.appModuleTs
      .replace("SAFE_HERO_CONTENT", "SAFE_HERO_CONTENT")
      .replace("Command</section>", "Command patched</section><aside data-uiux-node=\"injected\">UNREQUESTED_NEW_NODE</aside><h1>UNREQUESTED_PAGE_CHANGE</h1>");
    const outsideTarget = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      candidate: { ...previousOutput, appModuleTs: extraContent },
    });
    expect(outsideTarget.valid).toBe(false);

    const unchanged = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      changes: { title: "Command patched" },
      candidate: previousOutput,
    });
    expect(unchanged.valid).toBe(false);

    const targetChangedModule = previousOutput.appModuleTs.replace(
      ">Command</section>",
      ">Command patched</section>",
    );
    const cssAttack = validatePatchIntegrity({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      changes: { title: "Command patched" },
      candidate: {
        ...previousOutput,
        css: '[data-uiux-node="hero"] { display: none !important; }',
        appModuleTs: targetChangedModule,
      },
    });
    expect(cssAttack.valid).toBe(false);

    const previousExport = {
      ...previousOutput,
      specializedPageTsx: 'export function SynthesizedPage() { return <main><section data-uiux-node="hero">SAFE_HERO_CONTENT</section><section data-uiux-node="command">Command</section></main>; }',
    };
    const validExportPatch = validatePatchIntegrity({
      previousUiIr,
      previousOutput: previousExport,
      targetNodeId: "command",
      changes: { title: "Command patched" },
      candidate: {
        ...previousExport,
        appModuleTs: targetChangedModule,
        specializedPageTsx: previousExport.specializedPageTsx.replace(">Command</section>", ">Command patched</section>"),
      },
    });
    expect(validExportPatch.valid).toBe(true);
    const staleExport = validatePatchIntegrity({
      previousUiIr,
      previousOutput: previousExport,
      targetNodeId: "command",
      changes: { title: "Command patched" },
      candidate: { ...previousExport, appModuleTs: targetChangedModule },
    });
    expect(staleExport.valid).toBe(false);
  });

  it("rejects duplicate blueprint node IDs and accepts hosted HTML mixes independent of target order", () => {
    const duplicate = UiBlueprintSchema.safeParse({
      title: "Duplicate nodes",
      intentSummary: "Reject ambiguous patch targets",
      targetFramework: "react-tsx",
      layoutArchetype: "custom",
      nodes: [
        {
          nodeId: "same",
          region: "main",
          strategy: "reuse",
          componentId: "react/aurora-hero",
          title: "One",
          summary: "One",
          rationale: "One",
        },
        {
          nodeId: "same",
          region: "grid",
          strategy: "reuse",
          componentId: "react/command-bar",
          title: "Two",
          summary: "Two",
          rationale: "Two",
        },
      ],
    });
    expect(duplicate.success).toBe(false);

    const { store } = setupMultiFrameworkEnv();
    const nodes = [
      {
        nodeId: "node-html/ticker-strip",
        region: "main" as const,
        strategy: "reuse" as const,
        componentId: "html/ticker-strip",
        title: "Ticker",
        summary: "Ticker",
        rationale: "HTML capability",
      },
      {
        nodeId: "node-react/aurora-hero",
        region: "hero" as const,
        strategy: "reuse" as const,
        componentId: "react/aurora-hero",
        title: "Hero",
        summary: "Hero",
        rationale: "React capability",
      },
    ];
    const solved = resolveBlueprintCompatibility({
      blueprint: UiBlueprintSchema.parse({
        title: "Hosted mix",
        intentSummary: "HTML and React can coexist in hosted mode",
        targetFramework: "html-css-js",
        layoutArchetype: "landing",
        nodes,
      }),
      namespace: "multi",
      deliveryMode: "hosted-bundle",
      explicitComponentIds: new Set(["html/ticker-strip", "react/aurora-hero"]),
      store,
    });
    expect(solved.resolution.compatible).toBe(true);
    expect(solved.blueprint.targetFramework).toBe("react-tsx");
  });

  it("counts real custom-prefixed assets but not virtual create nodes in exposure checks", async () => {
    const realStore = new SqliteRegistryStore(":memory:");
    closers.push(() => realStore.close());
    realStore.upsertDualPlaneAsset(makeAsset({ id: "custom/foo", displayName: "Custom Foo", category: "custom" }));
    const realRetriever = new HybridRetriever(realStore);
    const realGuard = new AntiScrapingGuard(realStore);
    const exposureSpy = vi.spyOn(realGuard, "recordAndCheckExposure");
    const delegate = new DeterministicTemplateComposer();
    const omitUsedCapabilities: UiComposerEngine = {
      mode: "deterministic",
      compose: async (input) => {
        const result = await delegate.compose(input);
        return { ...result, output: { ...result.output, usedCapabilities: [] } };
      },
    };
    const realSessions = new SqliteDesignSessionStore(":memory:");
    closers.push(() => realSessions.close());
    const realApp = createUiuxApp({
      store: realStore,
      retriever: realRetriever,
      composer: omitUsedCapabilities,
      sessionStore: realSessions,
      guard: realGuard,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
    });
    const realResponse = await realApp.request("/v1/generate", {
      method: "POST",
      headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ namespace: "multi", prompt: "Custom Foo interactive component" }),
    });
    expect(realResponse.status).toBe(201);
    expect(exposureSpy.mock.calls.at(-1)?.[2]).toContain("custom/foo");

    const emptyStore = new SqliteRegistryStore(":memory:");
    const emptySessions = new SqliteDesignSessionStore(":memory:");
    closers.push(() => emptySessions.close(), () => emptyStore.close());
    const emptyGuard = new AntiScrapingGuard(emptyStore);
    const virtualSpy = vi.spyOn(emptyGuard, "recordAndCheckExposure");
    const virtualDelegate = new DeterministicTemplateComposer();
    const fakeVirtualCapability: UiComposerEngine = {
      mode: "deterministic",
      compose: async (input) => {
        const result = await virtualDelegate.compose(input);
        const virtualId = result.blueprint!.nodes[0]!.componentId;
        return {
          ...result,
          output: {
            ...result.output,
            usedCapabilities: [{ id: virtualId, name: "Virtual", adaptations: [] }],
          },
        };
      },
    };
    const emptyApp = createUiuxApp({
      store: emptyStore,
      retriever: new HybridRetriever(emptyStore),
      composer: fakeVirtualCapability,
      sessionStore: emptySessions,
      guard: emptyGuard,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
    });
    const virtualResponse = await emptyApp.request("/v1/generate", {
      method: "POST",
      headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ namespace: "multi", prompt: "Create a virtual fallback page" }),
    });
    expect(virtualResponse.status).toBe(201);
    expect(virtualSpy.mock.calls.at(-1)?.[2]).toEqual([]);
  });
  it("migrates legacy Session tables and persists lastOutput across reopen without public projection", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "uiux-step7-session-migration-"));
    const dbPath = path.join(directory, "sessions.sqlite");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE design_sessions (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        namespace TEXT NOT NULL,
        revision INTEGER NOT NULL,
        request_json TEXT,
        ui_ir_json TEXT NOT NULL,
        artifact_id TEXT,
        preview_url TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    const now = new Date().toISOString();
    const request = {
      namespace: "multi",
      prompt: "Legacy session migration",
      componentIds: ["react/aurora-hero"],
      deliveryMode: "hosted-bundle" as const,
    };
    legacy.prepare(`
      INSERT INTO design_sessions (
        id, tenant_id, namespace, revision, request_json, ui_ir_json, created_at, updated_at
      ) VALUES (?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      "legacy-session",
      "step7-tenant",
      "multi",
      JSON.stringify(request),
      JSON.stringify({ nodes: [] }),
      now,
      now,
    );
    legacy.close();

    const output = {
      title: "Persisted internal output",
      designRationale: "Migration fixture",
      usedCapabilities: [],
      css: "main { color: white; }",
      appModuleTs: 'export function mountApp(root: HTMLElement) { root.innerHTML = "<section data-uiux-node=\"node-custom/primary\"></section>"; }',
    };
    let sessions = new SqliteDesignSessionStore(dbPath);
    try {
      expect(sessions.getSession("step7-tenant", "legacy-session")?.lastOutput).toBeNull();
      sessions.commitRevision({
        tenantId: "step7-tenant",
        sessionId: "legacy-session",
        baseRevision: 0,
        request,
        uiIr: {
          nodes: [{
            nodeId: "node-custom/primary",
            componentId: "custom/primary",
            title: "Migrated node",
            summary: "Internal output is retained for future patches.",
          }],
        },
        artifactId: "art-migration",
        lastOutput: output,
      });
      sessions.close();

      sessions = new SqliteDesignSessionStore(dbPath);
      const restored = sessions.getSession("step7-tenant", "legacy-session");
      expect(restored?.revision).toBe(1);
      expect(restored?.lastOutput).toEqual(output);
      const publicJson = JSON.stringify(toPublicDesignSession(restored!));
      expect(publicJson).not.toContain("lastOutput");
      expect(publicJson).not.toContain("mountApp");
    } finally {
      sessions.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("replaces static HTML and JSX node fragments atomically across string and template literals", async () => {
    // 1. Real-world template-literal pattern (`const staticHtml = \`...\`; root.innerHTML = staticHtml;`)
    const kimiStyleModule = `export function mountApp(root: HTMLElement): () => void {
  const staticHtml = \`
    <main class="dms-app">
      <button
        type="button"
        class="dms-run-button"
        data-uiux-node="node-shadcn/button"
        data-variant="primary"
      >Run model</button>
      <article
        class="dms-metric-card"
        data-uiux-node="node-shadcn/card"
      >
        <p id="dms-metric-label">Generation speed</p>
        <span id="dms-metric-value">42.8</span>
      </article>
    </main>
  \`;
  root.innerHTML = staticHtml;
  const button = root.querySelector<HTMLButtonElement>('[data-uiux-node="node-shadcn/button"]');
  const handleRun = () => { if (button) button.textContent = "Running"; };
  button?.addEventListener("click", handleRun);
  return () => { button?.removeEventListener("click", handleRun); };
}`;

    const replacedHtml = replaceStaticNodeFragment(
      kimiStyleModule,
      "node-shadcn/button",
      `  <button type="button" class="dms-run-button" data-uiux-node="node-shadcn/button" data-variant="accent">Launch \`Local\` \${model}</button>\n`,
    );
    expect(replacedHtml.ok).toBe(true);
    if (!replacedHtml.ok) throw new Error(replacedHtml.error);
    expect(replacedHtml.nextFragment).toBe(
      '<button type="button" class="dms-run-button" data-uiux-node="node-shadcn/button" data-variant="accent">Launch `Local` ${model}</button>',
    );

    const uiIr: UiIr = {
      nodes: [
        { nodeId: "node-shadcn/button", componentId: "shadcn/button", title: "Run model", summary: "Trigger inference" },
        { nodeId: "node-shadcn/card", componentId: "shadcn/card", title: "Metric Card", summary: "Live tok/s" },
      ],
    };
    const previousOutput = {
      title: "Domestic Session",
      designRationale: "Initial",
      usedCapabilities: [
        { id: "shadcn/button", name: "Button", adaptations: ["primary"] },
        { id: "shadcn/card", name: "Card", adaptations: ["live-metric"] },
      ],
      css: ".dms-run-button { padding: 8px 16px; }",
      appModuleTs: kimiStyleModule,
    };
    const integrity = validatePatchIntegrity({
      previousUiIr: uiIr,
      previousOutput,
      requirePreviousOutput: true,
      targetNodeId: "node-shadcn/button",
      changes: { title: "Launch `Local` ${model}" },
      candidate: { ...previousOutput, appModuleTs: replacedHtml.sourceText },
    });
    expect(integrity.valid).toBe(true);

    const compiled = await compileHostedPreviewBundle(
      { ...previousOutput, appModuleTs: replacedHtml.sourceText },
      null,
    );
    expect(compiled.jsBytes).toBeGreaterThan(0);

    // 2. Direct string literal assignment (`main.innerHTML = "..."`)
    const directModule = `export function mountApp(root: HTMLElement): void {
  root.innerHTML = "<main><section data-uiux-node=\\"a\\">Old A</section><section data-uiux-node=\\"b\\">Keep B</section></main>";
}`;
    const directReplaced = replaceStaticNodeFragment(
      directModule,
      "a",
      '<section data-uiux-node="a">New A</section>',
    );
    expect(directReplaced.ok).toBe(true);

    // 3. JSX subtree replacement (standard & self-closing) + malformed/smuggled rejection
    const tsxSource = `export function SynthesizedPage() {
  return (
    <main>
      <section data-uiux-node="node-a">Keep A</section>
      <Widget data-uiux-node="node-b" label="Old B" />
    </main>
  );
}`;
    const jsxOk = replaceJsxNodeFragment(
      tsxSource,
      "node-b",
      '<section data-uiux-node="node-b"><h2>New B</h2></section>',
    );
    expect(jsxOk.ok).toBe(true);
    if (jsxOk.ok) {
      expect(jsxOk.sourceText).toContain('<section data-uiux-node="node-a">Keep A</section>');
      expect(jsxOk.sourceText).toContain('<section data-uiux-node="node-b"><h2>New B</h2></section>');
    }
    expect(replaceJsxNodeFragment(tsxSource, "node-b", '<section data-uiux-node="node-b">Unclosed').ok).toBe(false);
    expect(
      replaceJsxNodeFragment(
        tsxSource,
        "node-b",
        '<section data-uiux-node="node-b"><span data-uiux-node="node-a">Smuggled</span></section>',
      ).ok,
    ).toBe(false);
  });

  it("enforces NodePatchManifest boundaries and supports specialized-export patching", () => {
    const previousUiIr: UiIr = {
      nodes: [
        { nodeId: "hero", componentId: "react/hero", title: "Hero", summary: "Hero summary" },
        { nodeId: "command", componentId: "react/command", title: "Command", summary: "Command summary" },
      ],
    };
    const previousOutput = {
      title: "Workspace",
      designRationale: "Initial",
      usedCapabilities: [
        { id: "react/hero", name: "Hero", adaptations: ["original-hero"] },
        { id: "react/command", name: "Command", adaptations: ["original-cmd"] },
      ],
      css: "main { color: white; }",
      appModuleTs: `const HTML = "<main><section data-uiux-node=\\"hero\\">SAFE_HERO</section><section data-uiux-node=\\"command\\">Command</section></main>";
export function mountApp(root: HTMLElement): void { root.innerHTML = HTML; }`,
      specializedPageTsx: `export function SynthesizedPage() {
  return <main><section data-uiux-node="hero">SAFE_HERO</section><section data-uiux-node="command">Command</section></main>;
}`,
    };

    // Mismatched nodeId
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { title: "Command Pro" },
        submission: {
          nodeId: "hero",
          nodeHtml: '<section data-uiux-node="hero">Tampered</section>',
          nodeTsx: '<section data-uiux-node="hero">Tampered</section>',
        },
      }).ok,
    ).toBe(false);

    // Missing anchor
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { title: "Command Pro" },
        submission: {
          nodeId: "command",
          nodeHtml: "<section>Command Pro</section>",
          nodeTsx: '<section data-uiux-node="command">Command Pro</section>',
        },
      }).ok,
    ).toBe(false);

    // Sibling / smuggled non-target anchor
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { title: "Command Pro" },
        submission: {
          nodeId: "command",
          nodeHtml: '<section data-uiux-node="command">Command Pro</section><div data-uiux-node="extra">Extra</div>',
          nodeTsx: '<section data-uiux-node="command">Command Pro</section>',
        },
      }).ok,
    ).toBe(false);

    // No-op unchanged target
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { instructions: "Change something" },
        submission: {
          nodeId: "command",
          nodeHtml: '<section data-uiux-node="command">Command</section>',
          nodeTsx: '<section data-uiux-node="command">Command Updated</section>',
        },
      }).ok,
    ).toBe(false);

    // Missing requested title or summary
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { title: "Must Appear Title", summary: "Must Appear Summary" },
        submission: {
          nodeId: "command",
          nodeHtml: '<section data-uiux-node="command"><h2>Must Appear Title</h2></section>',
          nodeTsx: '<section data-uiux-node="command"><h2>Must Appear Title</h2></section>',
        },
      }).ok,
    ).toBe(false);

    // Missing nodeTsx when specializedPageTsx exists
    expect(
      applyNodePatchManifest({
        previousUiIr,
        previousOutput,
        targetNodeId: "command",
        changes: { title: "Command Pro" },
        submission: {
          nodeId: "command",
          nodeHtml: '<section data-uiux-node="command">Command Pro</section>',
        },
      }).ok,
    ).toBe(false);

    // Valid HTML + JSX + targetCapability patch
    const applied = applyNodePatchManifest({
      previousUiIr,
      previousOutput,
      targetNodeId: "command",
      changes: { title: "Command Pro", summary: "Fuzzy search bar" },
      submission: {
        nodeId: "command",
        nodeHtml: '<section data-uiux-node="command"><h2>Command Pro</h2><p>Fuzzy search bar</p></section>',
        nodeTsx: '<section data-uiux-node="command"><h2>Command Pro</h2><p>Fuzzy search bar</p></section>',
        designRationale: "Upgraded command bar with fuzzy search copy.",
        targetCapability: {
          name: "Command Pro",
          adaptations: ["fuzzy-search"],
        },
      },
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) throw new Error(applied.violations.join("; "));
    expect(applied.candidate.css).toBe(previousOutput.css);
    expect(applied.candidate.usedCapabilities).toEqual([
      { id: "react/hero", name: "Hero", adaptations: ["original-hero"] },
      { id: "react/command", name: "Command Pro", adaptations: ["fuzzy-search"] },
    ]);
    const sanitized = stripForSpecializedExport(applied.candidate, "step7-tenant", "art-patch-tsx");
    expect(sanitized.code).toContain("SAFE_HERO");
    expect(sanitized.code).toContain("Command Pro");
    expect(sanitized.strippedVaultMetadata).toBe(true);

    // Shared componentId across two nodes must keep shared capability metadata untouched
    const sharedIr: UiIr = {
      nodes: [
        { nodeId: "card-1", componentId: "react/card", title: "Card 1", summary: "One" },
        { nodeId: "card-2", componentId: "react/card", title: "Card 2", summary: "Two" },
      ],
    };
    const sharedOutput = {
      title: "Shared Cards",
      designRationale: "Initial",
      usedCapabilities: [{ id: "react/card", name: "Card", adaptations: ["shared"] }],
      css: "main {}",
      appModuleTs: `export function mountApp(root: HTMLElement): void { root.innerHTML = "<main><article data-uiux-node=\\"card-1\\">Card 1</article><article data-uiux-node=\\"card-2\\">Card 2</article></main>"; }`,
    };
    const sharedApplied = applyNodePatchManifest({
      previousUiIr: sharedIr,
      previousOutput: sharedOutput,
      targetNodeId: "card-2",
      changes: { title: "Card 2 Updated" },
      submission: {
        nodeId: "card-2",
        nodeHtml: '<article data-uiux-node="card-2">Card 2 Updated</article>',
        targetCapability: { name: "Renamed Shared Card", adaptations: ["would-break-card-1"] },
      },
    });
    expect(sharedApplied.ok).toBe(true);
    if (sharedApplied.ok) {
      expect(sharedApplied.candidate.usedCapabilities).toEqual([
        { id: "react/card", name: "Card", adaptations: ["shared"] },
      ]);
    }
  });

  it("fails fast without calling the model when ClaudeUiComposer.patchNode lacks previousOutput, and patches specialized-export sessions end-to-end", async () => {
    const { store, sessions, retriever } = setupMultiFrameworkEnv();

    // 1. Fail-fast when previousOutput is null
    const failFastClient = createMockAnthropicClient([]);
    const failFastComposer = new ClaudeUiComposer({ client: failFastClient as never });
    await expect(
      failFastComposer.patchNode({
        request: { namespace: "multi", prompt: "Patch missing previous output", deliveryMode: "hosted-bundle" },
        store,
        retriever,
        previousUiIr: {
          nodes: [
            { nodeId: "node-react/aurora-hero", componentId: "react/aurora-hero", title: "Hero", summary: "Hero" },
          ],
        },
        previousOutput: null,
        targetNodeId: "node-react/aurora-hero",
        changes: { title: "New Hero" },
      }),
    ).rejects.toMatchObject({
      code: "ERR_SYNTH_PATCH_INTEGRITY",
      httpStatus: 422,
    });
    expect(failFastClient.capturedRequests).toHaveLength(0);

    // 2. End-to-end specialized-export session generate -> patch via vault_submit_node_patch
    const mockClient = createMockAnthropicClient([
      async (tools) => {
        await tools.get("plan_submit_blueprint")!.run({
          blueprintVersion: "1.0",
          title: "Export Studio",
          intentSummary: "Hero + Command Bar exportable",
          targetFramework: "react-tsx",
          layoutArchetype: "workspace",
          nodes: [
            {
              nodeId: "node-react/aurora-hero",
              region: "hero",
              strategy: "reuse",
              componentId: "react/aurora-hero",
              title: "Aurora Hero",
              summary: "Hero overview",
              rationale: "Top banner",
            },
            {
              nodeId: "node-react/command-bar",
              region: "toolbar",
              strategy: "reuse",
              componentId: "react/command-bar",
              title: "Command Bar",
              summary: "Action bar",
              rationale: "Quick navigation",
            },
          ],
        });
        return {};
      },
      async (tools) => {
        const res = JSON.parse(
          await tools.get("vault_submit_synthesized_ui")!.run({
            title: "Export Studio",
            designRationale: "Initial exportable layout",
            usedCapabilities: [
              { id: "react/aurora-hero", name: "Aurora Hero", adaptations: ["themed"] },
              { id: "react/command-bar", name: "Command Bar", adaptations: ["toolbar"] },
            ],
            css: "main { padding: 20px; }",
            appModuleTs: `const HTML = "<main><section data-uiux-node=\\"node-react/aurora-hero\\">Aurora Hero</section><section data-uiux-node=\\"node-react/command-bar\\">Command Bar</section></main>";
export function mountApp(root: HTMLElement): void { root.innerHTML = HTML; }`,
            specializedPageTsx: `export function ExportStudioPage() {
  return <main><section data-uiux-node="node-react/aurora-hero">Aurora Hero</section><section data-uiux-node="node-react/command-bar">Command Bar</section></main>;
}`,
          }),
        );
        expect(res.status).toBe("compiled_ok");
        return {};
      },
      async (tools) => {
        const missingTsx = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Bar v2</section>',
          }),
        );
        expect(missingTsx.status).toBe("patch_integrity_error");

        const accepted = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Bar v2</section>',
            nodeTsx: '<section data-uiux-node="node-react/command-bar">Command Bar v2</section>',
            designRationale: "Updated command bar in both preview and specialized export.",
          }),
        );
        expect(accepted.status).toBe("compiled_ok");
        return {};
      },
    ]);

    const app = createUiuxApp({
      store,
      retriever,
      composer: new ClaudeUiComposer({ client: mockClient as never }),
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.step7",
    });

    const created = DesignSessionSchema.parse(
      await (
        await app.request("/v1/sessions", {
          method: "POST",
          headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ namespace: "multi" }),
        })
      ).json(),
    );

    const genRes = await app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "export-gen-1",
      },
      body: JSON.stringify({
        prompt: "Build an exportable workspace",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        deliveryMode: "specialized-export",
      }),
    });
    expect(genRes.status).toBe(201);

    const patchRes = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "export-patch-1",
      },
      body: JSON.stringify({
        nodeId: "node-react/command-bar",
        baseRevision: 1,
        changes: { title: "Command Bar v2" },
      }),
    });
    expect(patchRes.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patchRes.json());
    expect(rev2.generation.specializedExport?.code).toContain("Aurora Hero");
    expect(rev2.generation.specializedExport?.code).toContain("Command Bar v2");
  });

  it("treats empty-string specializedPageTsx and optional nodeTsx as absent during generate, patch, and export", async () => {
    const { store, retriever } = setupMultiFrameworkEnv();
    const previousUiIr: UiIr = {
      nodes: [
        { nodeId: "node-react/aurora-hero", componentId: "react/aurora-hero", title: "Hero", summary: "Hero" },
        { nodeId: "node-react/command-bar", componentId: "react/command-bar", title: "Command", summary: "Cmd" },
      ],
    };
    const previousOutputWithEmptyTsx = {
      title: "Hosted Studio",
      designRationale: "Initial hosted layout",
      usedCapabilities: [
        { id: "react/aurora-hero", name: "Aurora Hero", adaptations: ["themed"] },
        { id: "react/command-bar", name: "Command Bar", adaptations: ["toolbar"] },
      ],
      css: "main { padding: 16px; }",
      appModuleTs: `const HTML = "<main><section data-uiux-node=\\"node-react/aurora-hero\\">Hero</section><section data-uiux-node=\\"node-react/command-bar\\">Command</section></main>";
export function mountApp(root: HTMLElement): void { root.innerHTML = HTML; }`,
      specializedPageTsx: "   ",
    };

    // 1. Direct manifest splice tolerates whitespace-only previous specializedPageTsx and empty optional submission fields
    const applied = applyNodePatchManifest({
      previousUiIr,
      previousOutput: previousOutputWithEmptyTsx,
      targetNodeId: "node-react/command-bar",
      changes: { title: "Command Pro" },
      submission: {
        nodeId: "node-react/command-bar",
        nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Pro</section>',
        nodeTsx: "",
        designRationale: "   ",
      },
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) throw new Error(applied.violations.join("; "));
    expect(applied.candidate.specializedPageTsx).toBeUndefined();
    expect(applied.candidate.designRationale).toBe("Initial hosted layout");

    // 2. Export sanitizer falls back to appModuleTs when specializedPageTsx is empty
    const exported = stripForSpecializedExport(previousOutputWithEmptyTsx, "step7-tenant", "art-empty-tsx");
    expect(exported.code).toContain("mountApp");

    // 3. ClaudeUiComposer normalizes empty specializedPageTsx on generate and patches legacy empty-string outputs cleanly
    const mockClient = createMockAnthropicClient([
      async (tools) => {
        await tools.get("plan_submit_blueprint")!.run({
          blueprintVersion: "1.0",
          title: "Hosted Studio",
          intentSummary: "Hero + Command Bar",
          targetFramework: "react-tsx",
          layoutArchetype: "workspace",
          nodes: [
            {
              nodeId: "node-react/aurora-hero",
              region: "hero",
              strategy: "reuse",
              componentId: "react/aurora-hero",
              title: "Aurora Hero",
              summary: "Hero",
              rationale: "Banner",
            },
            {
              nodeId: "node-react/command-bar",
              region: "toolbar",
              strategy: "reuse",
              componentId: "react/command-bar",
              title: "Command Bar",
              summary: "Cmd",
              rationale: "Toolbar",
            },
          ],
        });
        return {};
      },
      async (tools) => {
        const res = JSON.parse(
          await tools.get("vault_submit_synthesized_ui")!.run({
            ...previousOutputWithEmptyTsx,
            specializedPageTsx: "",
          }),
        );
        expect(res.status).toBe("compiled_ok");
        return {};
      },
      async (tools) => {
        const res = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar">Command Bar Updated</section>',
            nodeTsx: "",
            designRationale: "",
          }),
        );
        expect(res.status).toBe("compiled_ok");
        return {};
      },
    ]);

    const composer = new ClaudeUiComposer({ client: mockClient as never });
    const generated = await composer.compose({
      request: {
        namespace: "multi",
        prompt: "Build hosted workspace",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        deliveryMode: "hosted-bundle",
      },
      store,
      retriever,
    });
    expect(generated.output.specializedPageTsx).toBeUndefined();

    const patched = await composer.patchNode({
      request: {
        namespace: "multi",
        prompt: "Patch hosted workspace",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        deliveryMode: "hosted-bundle",
      },
      store,
      retriever,
      previousUiIr,
      previousOutput: { ...previousOutputWithEmptyTsx, specializedPageTsx: "" },
      targetNodeId: "node-react/command-bar",
      changes: { title: "Command Bar Updated" },
    });
    expect(patched.output.specializedPageTsx).toBeUndefined();
    const patchRequest = mockClient.capturedRequests[2] as { messages: Array<{ content: string }> };
    const patchPayload = JSON.parse(patchRequest.messages[0]!.content) as {
      requiresNodeTsx?: boolean;
      previousNodeTsx?: string;
    };
    expect(patchPayload.requiresNodeTsx).toBe(false);
    expect(patchPayload.previousNodeTsx).toBeUndefined();
  });
});
