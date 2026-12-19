import {
  ClaudeUiComposer,
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  applyNodePatchManifest,
  buildDesignBrief,
  compileHostedPreviewBundle,
  extractScopedNodeCss,
  resolveHtmlLang,
  stripForSpecializedExport,
  upsertScopedNodeCss,
  validatePatchIntegrity,
  validateScopedNodeCss,
  verifyScopedCssDiff,
} from "@uiux-agent/composer";
import {
  HybridRetriever,
  SqliteDesignSessionStore,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import {
  DesignSessionSchema,
  SessionGenerationResponseSchema,
  type DualPlaneComponentAsset,
  type SynthesizedUiOutput,
  type TenantPolicy,
  type UiIr,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterEach, describe, expect, it } from "vitest";

const TENANT_KEY = "sk_live_p1_tenant";
const ADMIN_KEY = "sk_admin_p1";
const SIGNING_SECRET = "p1-signing-secret-0123456789abcdef";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "p1-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["multi"],
    allowSpecializedExport: true,
    maxRequestsPerMinute: 200,
    maxUniqueComponentsPerHour: 200,
  },
];

interface MockToolDef {
  name: string;
  run: (input: Record<string, unknown>) => Promise<string>;
}

function createMockAnthropicClient(
  turns: Array<(tools: Map<string, MockToolDef>, request: unknown) => Promise<void>>,
) {
  let turnIndex = 0;
  const capturedRequests: unknown[] = [];
  return {
    capturedRequests,
    beta: {
      messages: {
        toolRunner(request: { tools: MockToolDef[]; model?: string }) {
          capturedRequests.push(request);
          const turn = turns[turnIndex++];
          if (!turn) {
            throw new Error(`Unexpected mock turn #${turnIndex}`);
          }
          const tools = new Map(request.tools.map((tool) => [tool.name, tool]));
          return {
            async *[Symbol.asyncIterator]() {
              await turn(tools, request);
              yield {
                async *[Symbol.asyncIterator]() {},
                async finalMessage() {
                  return {
                    model: request.model ?? "claude-mock",
                    usage: {
                      input_tokens: 120,
                      output_tokens: 80,
                      cache_read_input_tokens: 40,
                    },
                    content: [{ type: "text", text: "done" }],
                  };
                },
              };
            },
          };
        },
      },
    },
  };
}

const closers: Array<() => void> = [];

afterEach(() => {
  while (closers.length > 0) {
    closers.pop()?.();
  }
});

function setupTestEnv() {
  const store = new SqliteRegistryStore(":memory:");
  const sessions = new SqliteDesignSessionStore(":memory:");
  closers.push(() => sessions.close(), () => store.close());
  const now = new Date().toISOString();

  store.upsertDesignTokens({
    namespace: "multi",
    version: "1.0.0",
    domains: {
      color: {
        canvas: { value: "#090b10", cssVar: "--surface-canvas" },
        primary: { value: "#6366f1", cssVar: "--accent-primary" },
      },
      typography: {},
      spacing: {},
      radius: {},
      shadow: {},
      motion: {},
    },
    cssRootVariables: {
      "--surface-canvas": "#090b10",
      "--text-primary": "#f5f7fb",
      "--accent-primary": "#6366f1",
      "--accent-cyan": "#22d3ee",
    },
    updatedAt: now,
  });

  const addReactComponent = (id: string, displayName: string, category: "hero" | "navigation") => {
    const name = id.split("/")[1]!;
    const asset: DualPlaneComponentAsset = {
      publicContract: {
        id,
        namespace: "multi",
        name,
        displayName,
        version: "1.0.0",
        tier: "composite",
        category,
        framework: "react-tsx",
        styleSystem: "tailwind",
        summary: `${displayName} interactive component.`,
        useCases: ["Interactive workspaces"],
        antiPatterns: ["Avoid nested root landmarks"],
        visualTags: [category, "react", "tailwind"],
        interactionPrimitives: ["keyboard-focus", "hover-lift"],
        motionProfile: {
          library: "css",
          intensity: "subtle",
          supportsReducedMotion: true,
        },
        propsContract: [
          { name: "title", type: "string", required: false, description: "Primary title" },
        ],
        events: ["onAction"],
        slots: [{ name: "default", description: "Main content" }],
        customizableDimensions: [
          {
            key: "variant",
            label: "Variant",
            type: "variant",
            options: ["primary", "accent", "outline"],
            description: "Visual emphasis",
          },
        ],
        variants: ["primary", "accent", "outline"],
        designTokenRefs: ["--accent-primary", "--surface-canvas"],
        externalPackageNames: [],
        qualityScore: 94,
        updatedAt: now,
      },
      privateVault: {
        id,
        namespace: "multi",
        contentHash: `hash-${id}`,
        entryFile: `${id}.tsx`,
        exports: [displayName.replace(/\s+/g, "")],
        sourceFiles: [
          {
            relativePath: `private/${id}.tsx`,
            content: `export function ${displayName.replace(/\s+/g, "")}() { return <section>${displayName}</section>; }`,
            language: "tsx",
            role: "entry",
          },
        ],
        internalDeps: [],
        externalDeps: { react: "^19.0.0" },
        extensionGuide: {
          safeMutationPoints: ["title", "summary", "variant"],
          invariants: ["Preserve semantic ARIA states"],
          compositionTips: ["Use root design tokens"],
          stateHooks: ["useState"],
        },
        examples: [],
        provenance: {
          originType: "open-source-curated",
          sourceRepo: "p1-test-repo",
          license: "MIT",
        },
        updatedAt: now,
      },
      embeddingText: `${displayName} ${category} react tailwind`,
    };
    store.upsertDualPlaneAsset(asset);
  };

  addReactComponent("react/aurora-hero", "Aurora Hero", "hero");
  addReactComponent("react/command-bar", "Command Bar", "navigation");

  const retriever = new HybridRetriever(store);
  return { store, sessions, retriever };
}

describe("P1: Design brief, dynamic html lang, and scoped nodeCss patches", () => {
  it("resolves and sanitizes html lang dynamically across bundler and deterministic composer", async () => {
    expect(
      resolveHtmlLang({
        namespace: "multi",
        prompt: "Build a crisp Swiss light telemetry console",
        deliveryMode: "hosted-bundle",
      }),
    ).toBe("en");

    expect(
      resolveHtmlLang({
        namespace: "multi",
        prompt: "设计一个简洁的浅色模型控制台",
        deliveryMode: "hosted-bundle",
      }),
    ).toBe("zh-CN");

    expect(
      resolveHtmlLang({
        namespace: "multi",
        prompt: "Build a console",
        deliveryMode: "hosted-bundle",
        customizations: { copyLanguage: "ja-JP" },
      }),
    ).toBe("ja-JP");

    // Malicious lang value falls back safely without HTML attribute breakout
    expect(
      resolveHtmlLang({
        namespace: "multi",
        prompt: "Build a console",
        deliveryMode: "hosted-bundle",
        customizations: { copyLanguage: 'en"><script>alert(1)</script>' },
      }),
    ).toBe("en");

    const sampleOutput: SynthesizedUiOutput = {
      title: "Lang Check",
      designRationale: "Check dynamic lang attribute",
      usedCapabilities: [],
      css: "main { padding: 16px; }",
      appModuleTs: 'export function mountApp(root: HTMLElement) { root.innerHTML = "<main>Hello</main>"; }',
    };
    const enBundle = await compileHostedPreviewBundle(sampleOutput, null, { lang: "en-US" });
    expect(enBundle.html).toContain('<html lang="en-US">');

    const unsafeBundle = await compileHostedPreviewBundle(sampleOutput, null, {
      lang: 'zh"><script>alert(1)</script>',
    });
    expect(unsafeBundle.html).toContain('<html lang="zh-CN">');
    expect(unsafeBundle.html).not.toContain("<script>alert(1)</script>");

    const { store, retriever } = setupTestEnv();
    const deterministic = new DeterministicTemplateComposer();
    const composed = await deterministic.compose({
      request: {
        namespace: "multi",
        prompt: "Build an English workspace with command bar",
        componentIds: ["react/command-bar"],
        deliveryMode: "hosted-bundle",
        customizations: { copyLanguage: "en-US" },
      },
      store,
      retriever,
    });
    expect(composed.bundle.html).toContain('<html lang="en-US">');
  });

  it("translates customizations into a structured light/dark DesignBrief without vault internals", () => {
    const { store } = setupTestEnv();
    const tokens = store.getDesignTokens("multi");

    const lightBrief = buildDesignBrief(
      {
        namespace: "multi",
        prompt: "Design a daylight editorial launch console",
        deliveryMode: "hosted-bundle",
        customizations: {
          brandColors: { primary: "#0f766e", accent: "#d97706", surface: "#f8fafc" },
          tone: "Swiss editorial minimal",
          layoutPreference: "asymmetric two-column split",
          motionIntensity: "expressive",
          extraInteractions: ["keyboard shortcut focus", "live status filter"],
          copyLanguage: "en",
        },
      },
      tokens,
    );

    expect(lightBrief.surfaceMode).toBe("light");
    expect(lightBrief.copyLanguage).toBe("en");
    expect(lightBrief.brandColors).toEqual({
      primary: "#0f766e",
      accent: "#d97706",
      surface: "#f8fafc",
    });
    expect(lightBrief.paletteGuidance).toContain(":root");
    expect(lightBrief.paletteGuidance.toLowerCase()).toContain("light");
    expect(lightBrief.aestheticDirection).toContain("Swiss editorial minimal");
    expect(lightBrief.aestheticDirection).toContain("asymmetric two-column split");
    expect(lightBrief.motionProfile.intensity).toBe("expressive");
    expect(lightBrief.interactionRequirements).toEqual([
      "keyboard shortcut focus",
      "live status filter",
    ]);
    expect(lightBrief.patchSafeRules.length).toBeGreaterThanOrEqual(2);

    const darkBrief = buildDesignBrief(
      {
        namespace: "multi",
        prompt: "设计一个深色监控终端",
        deliveryMode: "hosted-bundle",
      },
      tokens,
    );
    expect(darkBrief.surfaceMode).toBe("dark");
    expect(darkBrief.copyLanguage).toBe("zh-CN");
    expect(darkBrief.motionProfile.intensity).toBe("subtle");
  });

  it("validates scoped nodeCss strictly and blocks every non-target CSS escape vector", () => {
    const target = "node-shadcn/button";

    const validCss = `
      /* Accent button treatment */
      [data-uiux-node="node-shadcn/button"] {
        --btn-accent: #22d3ee;
        background: linear-gradient(135deg, var(--btn-accent), #6366f1);
        color: #05070d;
      }
      button[data-uiux-node='node-shadcn/button'].dms-run-button[data-variant="accent"]:hover,
      [data-uiux-node="node-shadcn/button"]:focus-visible {
        transform: translateY(-1px);
        box-shadow: 0 10px 24px rgba(34, 211, 238, 0.28);
      }
      [data-uiux-node="node-shadcn/button"] > svg,
      [data-uiux-node="node-shadcn/button"] .dms-label + .dms-badge {
        color: inherit;
      }
      @media (max-width: 760px) {
        [data-uiux-node="node-shadcn/button"] {
          width: 100%;
        }
      }
      @supports (color: color-mix(in srgb, red 50%, blue)) {
        [data-uiux-node="node-shadcn/button"] {
          border-color: color-mix(in srgb, #22d3ee 60%, transparent);
        }
      }
    `;
    const valid = validateScopedNodeCss(validCss, target);
    expect(valid.valid).toBe(true);
    expect(valid.violations).toEqual([]);

    const invalidCases: Array<[string, string]> = [
      ["global :root override", ":root { --accent-primary: red; }"],
      ["global body rule", "body { background: white; }"],
      ["global class rule", ".dms-metric-card { display: none; }"],
      ["comma list smuggling", '[data-uiux-node="node-shadcn/button"], .dms-metric-card { opacity: 0; }'],
      ["adjacent sibling escape", '[data-uiux-node="node-shadcn/button"] + article { display: none; }'],
      ["general sibling escape", '[data-uiux-node="node-shadcn/button"] ~ * { opacity: 0.2; }'],
      ["leading ancestor selector", '.dms-panel [data-uiux-node="node-shadcn/button"] { color: red; }'],
      [":has ancestor escape", 'section:has([data-uiux-node="node-shadcn/button"]) { background: red; }'],
      [":is functional escape", ':is([data-uiux-node="node-shadcn/button"], body) { color: red; }'],
      [":not negation escape", ':not([data-uiux-node="node-shadcn/button"]) { display: none; }'],
      ["CSS nesting sibling escape", '[data-uiux-node="node-shadcn/button"] { & + article { display: none; } }'],
      ["CSS nesting parent inversion", '[data-uiux-node="node-shadcn/button"] { body & { background: red; } }'],
      ["wildcard attribute match", '[data-uiux-node^="node-shadcn"] { color: red; }'],
      ["case-insensitive attribute flag", '[data-uiux-node="node-shadcn/button" i] { color: red; }'],
      ["references another node", '[data-uiux-node="node-shadcn/button"] [data-uiux-node="node-shadcn/card"] { display: none; }'],
      ["disallowed @import", '@import url("https://example.com/x.css"); [data-uiux-node="node-shadcn/button"] { color: red; }'],
      ["disallowed global @keyframes", '@keyframes pulse { from { opacity: 0; } to { opacity: 1; } } [data-uiux-node="node-shadcn/button"] { animation: pulse 1s; }'],
      ["disallowed @layer", '@layer override { [data-uiux-node="node-shadcn/button"] { color: red; } }'],
      ["style breakout", '[data-uiux-node="node-shadcn/button"] { content: "</style><script>alert(1)</script>"; }'],
      ["marker spoofing", '/* uiux-node-css:end node-shadcn/button */ body { color: red; }'],
      ["javascript url", '[data-uiux-node="node-shadcn/button"] { background: url("javascript:alert(1)"); }'],
      ["legacy expression", '[data-uiux-node="node-shadcn/button"] { width: expression(alert(1)); }'],
      ["escaped attribute name", '[data-uiux-node="node-shadcn/button"] [data-\\75iux-node="node-shadcn/card"] { color: red; }'],
      ["comment-only CSS", "/* nothing here */"],
      ["unbalanced braces", '[data-uiux-node="node-shadcn/button"] { color: red;'],
    ];

    for (const [label, css] of invalidCases) {
      const result = validateScopedNodeCss(css, target);
      expect(result.valid, `Expected "${label}" to be rejected`).toBe(false);
      expect(result.violations.length, `Expected violation details for "${label}"`).toBeGreaterThan(0);
    }
  });

  it("splices, replaces, and verifies scoped nodeCss across sequential multi-node patches and export", () => {
    const uiIr: UiIr = {
      nodes: [
        { nodeId: "node-shadcn/button", componentId: "shadcn/button", title: "Run model", summary: "Trigger inference" },
        { nodeId: "node-shadcn/card", componentId: "shadcn/card", title: "Metric Card", summary: "Live tok/s" },
      ],
    };
    const rev1: SynthesizedUiOutput = {
      title: "Console",
      designRationale: "Initial",
      usedCapabilities: [
        { id: "shadcn/button", name: "Button", adaptations: ["primary"] },
        { id: "shadcn/card", name: "Card", adaptations: ["live-metric"] },
      ],
      css: ".dms-app { padding: 24px; }\n.dms-run-button { background: #111827; color: #f9fafb; }",
      appModuleTs: `const HTML = '<main><button data-uiux-node="node-shadcn/button" data-variant="primary" class="dms-run-button">Run model</button><article data-uiux-node="node-shadcn/card" class="dms-card">42.8 tok/s</article></main>';
export function mountApp(root: HTMLElement): void { root.innerHTML = HTML; }`,
      specializedPageTsx: `export function Page() { return <main><button data-uiux-node="node-shadcn/button" data-variant="primary">Run model</button><article data-uiux-node="node-shadcn/card">42.8 tok/s</article></main>; }`,
    };

    // 1. Rev 1 -> Rev 2: HTML + scoped nodeCss on button
    const buttonCssV1 = '[data-uiux-node="node-shadcn/button"][data-variant="accent"] { background: #22d3ee; color: #05070d; }';
    const rev2Applied = applyNodePatchManifest({
      previousUiIr: uiIr,
      previousOutput: rev1,
      targetNodeId: "node-shadcn/button",
      changes: { title: "Launch Local Model", variant: "accent" },
      submission: {
        nodeId: "node-shadcn/button",
        nodeHtml: '<button data-uiux-node="node-shadcn/button" data-variant="accent" class="dms-run-button">Launch Local Model</button>',
        nodeTsx: '<button data-uiux-node="node-shadcn/button" data-variant="accent">Launch Local Model</button>',
        nodeCss: buttonCssV1,
      },
    });
    expect(rev2Applied.ok).toBe(true);
    if (!rev2Applied.ok) throw new Error(rev2Applied.violations.join("; "));
    expect(extractScopedNodeCss(rev2Applied.candidate.css, "node-shadcn/button").body).toBe(buttonCssV1);

    // 2. Rev 2 -> Rev 3: Pure CSS-only patch on card (HTML unchanged, nodeTsx optional)
    const cardCssV1 = '[data-uiux-node="node-shadcn/card"] { border-color: #22d3ee; }';
    const rev3Applied = applyNodePatchManifest({
      previousUiIr: uiIr,
      previousOutput: rev2Applied.candidate,
      targetNodeId: "node-shadcn/card",
      changes: { instructions: "Highlight card border in cyan" },
      submission: {
        nodeId: "node-shadcn/card",
        nodeHtml: '<article data-uiux-node="node-shadcn/card" class="dms-card">42.8 tok/s</article>',
        nodeCss: cardCssV1,
      },
    });
    expect(rev3Applied.ok).toBe(true);
    if (!rev3Applied.ok) throw new Error(rev3Applied.violations.join("; "));
    expect(extractScopedNodeCss(rev3Applied.candidate.css, "node-shadcn/button").body).toBe(buttonCssV1);
    expect(extractScopedNodeCss(rev3Applied.candidate.css, "node-shadcn/card").body).toBe(cardCssV1);

    // 3. Rev 3 -> Rev 4: Replace button scoped CSS in-place while preserving card block and base CSS
    const buttonCssV2 = '[data-uiux-node="node-shadcn/button"][data-variant="accent"] { background: #10b981; color: #022c22; }';
    const rev4Applied = applyNodePatchManifest({
      previousUiIr: uiIr,
      previousOutput: rev3Applied.candidate,
      targetNodeId: "node-shadcn/button",
      changes: { instructions: "Switch accent to emerald" },
      submission: {
        nodeId: "node-shadcn/button",
        nodeHtml: '<button data-uiux-node="node-shadcn/button" data-variant="accent" class="dms-run-button">Launch Local Model</button>',
        nodeCss: buttonCssV2,
      },
    });
    expect(rev4Applied.ok).toBe(true);
    if (!rev4Applied.ok) throw new Error(rev4Applied.violations.join("; "));
    expect(extractScopedNodeCss(rev4Applied.candidate.css, "node-shadcn/button").body).toBe(buttonCssV2);
    expect(extractScopedNodeCss(rev4Applied.candidate.css, "node-shadcn/card").body).toBe(cardCssV1);
    expect(rev4Applied.candidate.css).not.toContain("#05070d");
    expect(rev4Applied.candidate.css).toContain(cardCssV1);

    // 4. Rev 4 -> Rev 5: HTML-only patch on button with blank nodeCss preserves existing button scoped CSS
    const rev5Applied = applyNodePatchManifest({
      previousUiIr: uiIr,
      previousOutput: rev4Applied.candidate,
      targetNodeId: "node-shadcn/button",
      changes: { title: "Run Instant Inference" },
      submission: {
        nodeId: "node-shadcn/button",
        nodeHtml: '<button data-uiux-node="node-shadcn/button" data-variant="accent" class="dms-run-button">Run Instant Inference</button>',
        nodeTsx: '<button data-uiux-node="node-shadcn/button" data-variant="accent">Run Instant Inference</button>',
        nodeCss: "   ",
      },
    });
    expect(rev5Applied.ok).toBe(true);
    if (!rev5Applied.ok) throw new Error(rev5Applied.violations.join("; "));
    expect(extractScopedNodeCss(rev5Applied.candidate.css, "node-shadcn/button").body).toBe(buttonCssV2);
    expect(extractScopedNodeCss(rev5Applied.candidate.css, "node-shadcn/card").body).toBe(cardCssV1);

    // 5. Rejects no-op when neither HTML nor scoped CSS changed
    const noOp = applyNodePatchManifest({
      previousUiIr: uiIr,
      previousOutput: rev4Applied.candidate,
      targetNodeId: "node-shadcn/button",
      changes: { instructions: "Change something" },
      submission: {
        nodeId: "node-shadcn/button",
        nodeHtml: '<button data-uiux-node="node-shadcn/button" data-variant="accent" class="dms-run-button">Launch Local Model</button>',
        nodeCss: buttonCssV2,
      },
    });
    expect(noOp.ok).toBe(false);

    // 6. Independent validatePatchIntegrity rejects shared CSS tampering or non-target block edits
    const tamperedCardBlock = upsertScopedNodeCss(
      rev4Applied.candidate.css,
      "node-shadcn/card",
      '[data-uiux-node="node-shadcn/card"] { opacity: 0.1; }',
    );
    expect(tamperedCardBlock.ok).toBe(true);
    if (!tamperedCardBlock.ok) throw new Error("unexpected");
    const tamperCheck = verifyScopedCssDiff(
      rev4Applied.candidate.css,
      tamperedCardBlock.css,
      "node-shadcn/button",
    );
    expect(tamperCheck.valid).toBe(false);

    const directGuardTamper = validatePatchIntegrity({
      previousUiIr: uiIr,
      previousOutput: rev4Applied.candidate,
      targetNodeId: "node-shadcn/button",
      candidate: {
        ...rev4Applied.candidate,
        css: tamperedCardBlock.css,
      },
    });
    expect(directGuardTamper.valid).toBe(false);

    // 7. Specialized export keeps valid scoped CSS cleanly
    const exported = stripForSpecializedExport(rev5Applied.candidate, "p1-tenant", "art-p1-scoped");
    expect(exported.strippedVaultMetadata).toBe(true);
    expect(exported.css).toContain(buttonCssV2);
    expect(exported.css).toContain(cardCssV1);
  });

  it("wires DesignBrief, patch-safe prompts, scoped nodeCss self-repair, and previousNodeCss in Claude HTTP sessions", async () => {
    const { store, sessions, retriever } = setupTestEnv();

    const baseModule = `export function mountApp(root: HTMLElement): () => void {
  const staticHtml = \`<main><section data-uiux-node="node-react/aurora-hero" data-variant="primary">Aurora Hero</section><section data-uiux-node="node-react/command-bar" data-variant="default">Command Bar</section></main>\`;
  root.innerHTML = staticHtml;
  return () => {};
}`;

    const mockClient = createMockAnthropicClient([
      // Turn 1: Planner
      async (tools, req) => {
        const requestObj = req as { system: string; messages: Array<{ content: string }> };
        expect(requestObj.system).toContain("hierarchy");
        const payload = JSON.parse(requestObj.messages[0]!.content) as {
          designBrief?: { surfaceMode: string; copyLanguage: string };
        };
        expect(payload.designBrief?.surfaceMode).toBe("light");
        expect(payload.designBrief?.copyLanguage).toBe("en-US");

        await tools.get("plan_submit_blueprint")!.run({
          blueprintVersion: "1.0",
          title: "Swiss Daylight Studio",
          intentSummary: "Clean daylight workspace",
          targetFramework: "react-tsx",
          layoutArchetype: "workspace",
          nodes: [
            {
              nodeId: "node-react/aurora-hero",
              region: "hero",
              strategy: "reuse",
              componentId: "react/aurora-hero",
              title: "Aurora Hero",
              summary: "Hero section",
              rationale: "Primary focal header",
            },
            {
              nodeId: "node-react/command-bar",
              region: "toolbar",
              strategy: "reuse",
              componentId: "react/command-bar",
              title: "Command Bar",
              summary: "Quick command bar",
              rationale: "Action controls",
            },
          ],
        });
      },
      // Turn 2: Initial Synth
      async (tools, req) => {
        const requestObj = req as { system: string; messages: Array<{ content: string }> };
        expect(requestObj.system).toContain("innerHTML");
        expect(requestObj.system.toLowerCase()).toContain("hardcod");
        const payload = JSON.parse(requestObj.messages[0]!.content) as {
          designBrief?: { surfaceMode: string };
        };
        expect(payload.designBrief?.surfaceMode).toBe("light");

        const res = JSON.parse(
          await tools.get("vault_submit_synthesized_ui")!.run({
            title: "Swiss Daylight Studio",
            designRationale: "Daylight workspace with crisp hierarchy.",
            usedCapabilities: [
              { id: "react/aurora-hero", name: "Aurora Hero", adaptations: ["daylight"] },
              { id: "react/command-bar", name: "Command Bar", adaptations: ["toolbar"] },
            ],
            css: ":root { --surface-canvas: #f8fafc; --text-primary: #0f172a; } main { padding: 24px; }",
            appModuleTs: baseModule,
          }),
        );
        expect(res.status).toBe("compiled_ok");
      },
      // Turn 3: Patch #1 -> first submits unscoped CSS (rejected), second submits vault marker in nodeCss (rejected by leak gate), third succeeds
      async (tools, req) => {
        const requestObj = req as { system: string; messages: Array<{ content: string }> };
        expect(requestObj.system).toContain("nodeCss");
        const payload = JSON.parse(requestObj.messages[0]!.content) as {
          previousNodeCss?: string;
          designBrief?: { surfaceMode: string };
        };
        expect(payload.previousNodeCss).toBeUndefined();
        expect(payload.designBrief?.surfaceMode).toBe("light");

        const badScope = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar" data-variant="accent">Command Palette Pro</section>',
            nodeCss: '[data-uiux-node="node-react/aurora-hero"] { display: none; }',
          }),
        );
        expect(badScope.status).toBe("patch_integrity_error");

        const badLeak = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar" data-variant="accent">Command Palette Pro</section>',
            nodeCss: '/* @vault private/react/command-bar.tsx */\n[data-uiux-node="node-react/command-bar"] { border: 1px solid #0f766e; }',
          }),
        );
        expect(badLeak.status).toBe("leak_gate_error");

        const accepted = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar" data-variant="accent">Command Palette Pro</section>',
            nodeCss: '[data-uiux-node="node-react/command-bar"][data-variant="accent"] { background: #ecfeff; border: 1px solid #0f766e; }',
          }),
        );
        expect(accepted.status).toBe("compiled_ok");
      },
      // Turn 4: Patch #2 on same node receives previousNodeCss and updates it cleanly
      async (tools, req) => {
        const requestObj = req as { messages: Array<{ content: string }> };
        const payload = JSON.parse(requestObj.messages[0]!.content) as {
          previousNodeCss?: string;
        };
        expect(payload.previousNodeCss).toContain("#ecfeff");

        const accepted = JSON.parse(
          await tools.get("vault_submit_node_patch")!.run({
            nodeId: "node-react/command-bar",
            nodeHtml: '<section data-uiux-node="node-react/command-bar" data-variant="accent">Command Palette Pro</section>',
            nodeCss: '[data-uiux-node="node-react/command-bar"][data-variant="accent"] { background: #fef3c7; border: 1px solid #d97706; }',
          }),
        );
        expect(accepted.status).toBe("compiled_ok");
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
      publicBaseUrl: "http://uiux.p1",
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
        "idempotency-key": "p1-gen-1",
      },
      body: JSON.stringify({
        prompt: "Build a crisp Swiss daylight workspace",
        componentIds: ["react/aurora-hero", "react/command-bar"],
        customizations: {
          brandColors: { primary: "#0f766e", surface: "#f8fafc" },
          tone: "Swiss daylight minimal",
          copyLanguage: "en-US",
        },
      }),
    });
    expect(genRes.status).toBe(201);
    const rev1 = SessionGenerationResponseSchema.parse(await genRes.json());
    const preview1Res = await app.request(rev1.generation.previewUrl.replace("http://uiux.p1", ""));
    expect(preview1Res.status).toBe(200);
    expect(await preview1Res.text()).toContain('<html lang="en-US">');

    const patch1Res = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "p1-patch-1",
      },
      body: JSON.stringify({
        nodeId: "node-react/command-bar",
        baseRevision: 1,
        changes: { title: "Command Palette Pro", variant: "accent" },
      }),
    });
    expect(patch1Res.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patch1Res.json());
    const preview2Html = await (
      await app.request(rev2.generation.previewUrl.replace("http://uiux.p1", ""))
    ).text();
    expect(preview2Html).toContain("#ecfeff");
    expect(preview2Html).toContain('<html lang="en-US">');

    const patch2Res = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "idempotency-key": "p1-patch-2",
      },
      body: JSON.stringify({
        nodeId: "node-react/command-bar",
        baseRevision: 2,
        changes: { instructions: "Switch accent tint to warm amber" },
      }),
    });
    expect(patch2Res.status).toBe(201);
    const rev3 = SessionGenerationResponseSchema.parse(await patch2Res.json());
    const preview3Html = await (
      await app.request(rev3.generation.previewUrl.replace("http://uiux.p1", ""))
    ).text();
    expect(preview3Html).toContain("#fef3c7");
    expect(preview3Html).not.toContain("#ecfeff");
  });
});
