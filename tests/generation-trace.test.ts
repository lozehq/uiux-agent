import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ClaudeUiComposer,
  DeterministicTemplateComposer,
  GenerationTraceStore,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  GenerateUiResponseSchema,
  GenerationTraceSchema,
  type GenerationTrace,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/app.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");

const TENANT_KEY = "sk_trace_tenant_key_001";
const ADMIN_KEY = "sk_trace_admin_key";
const SIGNING_SECRET = "trace-signing-secret-0123456789abcdef";
const SENTINEL = "VAULT_PROPRIETARY_KERNEL_SENTINEL";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "trace-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: true,
    maxRequestsPerMinute: 500,
    maxUniqueComponentsPerHour: 100,
  },
];

const tenantHeaders = { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" };
const adminHeaders = { "x-admin-key": ADMIN_KEY };

type ScriptedTurn = (tools: Map<string, { run: (input: unknown) => Promise<string> }>) => Promise<void>;

/** Scripted stand-in for client.beta.messages.toolRunner: no network, no paid calls. */
function createMockAnthropicClient(turns: ScriptedTurn[]) {
  let cursor = 0;
  return {
    beta: {
      messages: {
        toolRunner(params: { tools: Array<{ name: string; run: (input: unknown) => Promise<string> }>; model: string }) {
          const tools = new Map(params.tools.map((tool) => [tool.name, tool]));
          const handler = turns[cursor++];
          if (!handler) throw new Error(`Unexpected toolRunner call #${cursor}`);
          return {
            params,
            async *[Symbol.asyncIterator]() {
              await handler(tools);
              yield {
                async *[Symbol.asyncIterator]() {},
                async finalMessage() {
                  return {
                    model: params.model,
                    stop_reason: "end_turn",
                    content: [],
                    usage: { input_tokens: 100, output_tokens: 200, cache_read_input_tokens: 0, iterations: [] },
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

const PLAN_TURN: ScriptedTurn = async (tools) => {
  await tools.get("plan_submit_blueprint")!.run({
    blueprintVersion: "1.0",
    title: "Nova Trace Studio",
    intentSummary: "Hero plus spotlight grid",
    targetFramework: "react-tsx",
    layoutArchetype: "landing",
    nodes: [
      {
        nodeId: "node-hero",
        region: "hero",
        strategy: "reuse",
        componentId: "aurora-hero-stage",
        title: "Aurora Hero",
        summary: "Opening statement",
        rationale: "The prompt asks for an aurora landing hero, and this is the only hero in the catalog.",
      },
      {
        nodeId: "node-grid",
        region: "main",
        strategy: "reuse",
        componentId: "spotlight-bento",
        title: "Spotlight Grid",
        summary: "Feature grid",
        rationale: "A pointer-tracking bento grid shows features better than a plain card list.",
      },
    ],
  });
};

function appModule(nodes: string[]): string {
  const sections = nodes.map((id) => `<section data-uiux-node=\\"${id}\\">${id}</section>`).join("");
  return `const HTML = "<main>${sections}</main>";\nexport function mountApp(root: HTMLElement): void { root.innerHTML = HTML; }`;
}

function synthTurn(decisionLog: Record<string, unknown>): ScriptedTurn {
  return async (tools) => {
    const base = {
      title: "Nova Trace Studio",
      designRationale: "Hero on top, spotlight grid below.",
      usedCapabilities: [
        { id: "aurora-hero-stage", name: "Aurora Hero", adaptations: ["brand colors"] },
        { id: "spotlight-bento", name: "Spotlight Bento", adaptations: ["three columns"] },
      ],
      css: "main { display: grid; gap: 24px; }",
    };
    // First try misses the grid anchor, so the server rejects it and the model self-heals.
    const first = JSON.parse(await tools.get("vault_submit_synthesized_ui")!.run({ ...base, appModuleTs: appModule(["node-hero"]) }));
    expect(first.status).not.toBe("compiled_ok");
    const second = JSON.parse(
      await tools.get("vault_submit_synthesized_ui")!.run({ ...base, appModuleTs: appModule(["node-hero", "node-grid"]), decisionLog }),
    );
    expect(second.status).toBe("compiled_ok");
  };
}

describe("Generation decision trace", () => {
  let store: SqliteRegistryStore;
  let retriever: HybridRetriever;
  let traceDir: string;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    retriever = new HybridRetriever(store);
    await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
      defaultSourceRepo: "uiux-fixtures",
    });
    traceDir = mkdtempSync(path.join(tmpdir(), "uiux-traces-"));
  });

  afterAll(() => {
    store.close();
    rmSync(traceDir, { recursive: true, force: true });
  });

  function makeApp(composer: UiComposerEngine, traces: GenerationTraceStore) {
    return createUiuxApp({
      store,
      retriever,
      composer,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.trace",
      traceStore: traces,
    });
  }

  async function generate(app: ReturnType<typeof createUiuxApp>, body: Record<string, unknown>) {
    return app.request("/v1/generate", { method: "POST", headers: tenantHeaders, body: JSON.stringify(body) });
  }

  it("records components, sources, candidates, rejections, design choices and steps for a deterministic run", async () => {
    const traces = new GenerationTraceStore({ directory: traceDir });
    const app = makeApp(new DeterministicTemplateComposer(), traces);
    const res = await generate(app, {
      prompt: "AI 产品落地页，带极光首屏和聚光灯便当网格",
      customizations: { brandColors: { primary: "#7c3aed" }, motionIntensity: "expressive" },
      deliveryMode: "hosted-bundle",
      targetTitle: "Nova AI",
    });
    expect(res.status).toBe(201);
    const raw = await res.json();
    const response = GenerateUiResponseSchema.parse(raw);

    // Safe default: the tenant response carries no trace at all.
    const tenantJson = JSON.stringify(raw);
    expect(tenantJson).not.toContain("trc_");
    expect(tenantJson).not.toContain("qualityNotes");

    // Admin-only, both by trace list and by artifact.
    expect((await app.request("/admin/traces")).status).toBe(403);
    expect((await app.request("/admin/traces", { headers: { "x-admin-key": "wrong" } })).status).toBe(403);
    expect((await app.request("/admin/traces", { headers: { authorization: `Bearer ${TENANT_KEY}` } })).status).toBe(403);
    const listed = (await (await app.request("/admin/traces?limit=5", { headers: adminHeaders })).json()) as {
      traces: Array<{ traceId: string; artifactId?: string; status: string }>;
    };
    expect(listed.traces[0]?.artifactId).toBe(response.artifactId);
    expect(listed.traces[0]?.status).toBe("succeeded");

    const byArtifact = await app.request(`/admin/artifacts/${response.artifactId}/trace`, { headers: adminHeaders });
    expect(byArtifact.status).toBe(200);
    const trace = GenerationTraceSchema.parse(await byArtifact.json());
    const byId = GenerationTraceSchema.parse(
      await (await app.request(`/admin/traces/${trace.traceId}`, { headers: adminHeaders })).json(),
    );
    expect(byId.traceId).toBe(trace.traceId);

    expect(trace.composerMode).toBe("deterministic");
    expect(trace.retrieval.length).toBeGreaterThanOrEqual(1);
    const search = trace.retrieval[0]!;
    expect(search.candidates.some((c) => c.outcome === "returned")).toBe(true);
    expect(search.candidates.every((c) => typeof c.score === "number")).toBe(true);

    expect(trace.components.length).toBeGreaterThanOrEqual(1);
    for (const component of trace.components.filter((c) => c.fromLibrary)) {
      expect(component.source?.library).toBeTruthy();
      expect(component.source?.originType).toBeTruthy();
      expect(tenantJson).not.toContain(component.source!.library!);
      expect(component.source?.contentHash).toBeTruthy();
      expect(component.why.length).toBeGreaterThan(0);
      expect(component.retrieval?.rank).toBeGreaterThanOrEqual(1);
    }
    // Every candidate a search showed is either on the page or listed as rejected with a reason.
    const placed = new Set(trace.components.map((c) => c.componentId));
    const rejectedIds = new Set(trace.rejected.map((r) => r.componentId));
    for (const retrieval of trace.retrieval) {
      for (const candidate of retrieval.candidates) expect(placed.has(candidate.componentId) || rejectedIds.has(candidate.componentId)).toBe(true);
    }
    // Spec 16: one search per page section, with the hero searched first.
    expect(trace.retrieval[0]!.query).toMatch(/^hero /);
    expect(trace.components.map((c) => c.componentId)).toEqual(expect.arrayContaining(["aurora-hero-stage", "spotlight-bento", "custom/footer"]));
    expect(trace.design.some((d) => d.aspect.toLowerCase().includes("color") && d.source === "request")).toBe(true);
    const stages = new Set(trace.steps.map((s) => s.stage));
    for (const stage of ["retrieval", "plan", "compile", "leak-gate"] as const) expect(stages.has(stage)).toBe(true);
    expect(trace.qualityNotes.length).toBeGreaterThan(0);

    // No private source, vault markers or source file contents anywhere in the trace.
    const traceJson = JSON.stringify(trace);
    expect(traceJson).not.toContain(SENTINEL);
    expect(traceJson).not.toContain("sourceFiles");
    expect(traceJson).not.toContain("extensionGuide");

    // Persisted for the Studio, which reads the same directory.
    expect(readdirSync(traceDir)).toContain(`${trace.traceId}.json`);
    const studio = createStudioApp({
      styleLibDir: path.join(rootDir, "style-library"),
      resolveDir: path.join(rootDir, "packages/studio"),
      traceDir,
    });
    const page = await studio.app.request(`http://127.0.0.1:3100/traces/${trace.traceId}`, { headers: { host: "127.0.0.1:3100" } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("选用的组件与来源");
    expect(html).toContain(trace.components.find((c) => c.fromLibrary)!.source!.library!);
    expect(html).not.toContain(SENTINEL);
    const api = await studio.app.request("http://127.0.0.1:3100/api/traces", {
      headers: { host: "127.0.0.1:3100", "sec-fetch-site": "same-origin" },
    });
    expect(api.status).toBe(200);
    const apiBody = (await api.json()) as { traces: Array<{ traceId: string }> };
    expect(apiBody.traces.map((t) => t.traceId)).toContain(trace.traceId);
    const missing = await studio.app.request("http://127.0.0.1:3100/traces/..%2Fsecret", { headers: { host: "127.0.0.1:3100" } });
    expect(missing.status).toBe(404);
  });

  it("records self-heal attempts and the model's decision log in Claude mode without putting it in the output", async () => {
    const traces = new GenerationTraceStore();
    const client = createMockAnthropicClient([
      PLAN_TURN,
      synthTurn({
        layoutReasoning: "Landing archetype: one strong hero, then proof through features.",
        componentChoices: [{ nodeId: "node-grid", componentId: "spotlight-bento", why: "Pointer glow draws the eye to features." }],
        knownWeaknesses: ["Hero copy is generic."],
      }),
    ]);
    const app = makeApp(new ClaudeUiComposer({ client: client as never }), traces);
    const res = await generate(app, {
      prompt: "Aurora landing with a spotlight feature grid",
      componentIds: ["aurora-hero-stage", "spotlight-bento"],
      deliveryMode: "hosted-bundle",
    });
    expect(res.status).toBe(201);
    const raw = await res.json();
    expect(JSON.stringify(raw)).not.toContain("decisionLog");
    expect(JSON.stringify(raw)).not.toContain("Pointer glow draws the eye");
    const { artifactId } = GenerateUiResponseSchema.parse(raw);

    const trace = traces.getByArtifact(artifactId) as GenerationTrace;
    expect(trace.composerMode).toBe("claude");
    expect(trace.plan?.planner).toBe("claude");
    const submissions = trace.steps.filter((s) => s.name === "vault_submit_synthesized_ui");
    expect(submissions.map((s) => s.attempt)).toEqual([1, 2]);
    expect(submissions[0]!.status).not.toBe("compiled_ok");
    expect(submissions[0]!.violations?.length ?? 0).toBeGreaterThan(0);
    expect(submissions[1]!.status).toBe("compiled_ok");
    expect(submissions[1]!.leakGate?.passed).toBe(true);
    expect(trace.modelRationale?.decisionLog?.knownWeaknesses).toEqual(["Hero copy is generic."]);
    expect(trace.modelRationale?.decisionLogWithheld).toBeFalsy();
    const grid = trace.components.find((c) => c.componentId === "spotlight-bento");
    expect(grid?.why.join(" ")).toContain("bento grid");
    expect(trace.usage?.inputTokens).toBeGreaterThan(0);
  });

  it("withholds a decision log that fails the leak gate", async () => {
    const traces = new GenerationTraceStore();
    const client = createMockAnthropicClient([
      PLAN_TURN,
      synthTurn({ layoutReasoning: "Copied straight from the @vault kernel notes." }),
    ]);
    const app = makeApp(new ClaudeUiComposer({ client: client as never }), traces);
    const res = await generate(app, {
      prompt: "Aurora landing with a spotlight feature grid",
      componentIds: ["aurora-hero-stage", "spotlight-bento"],
      deliveryMode: "hosted-bundle",
    });
    expect(res.status).toBe(201);
    const { artifactId } = GenerateUiResponseSchema.parse(await res.json());
    const trace = traces.getByArtifact(artifactId) as GenerationTrace;
    expect(trace.modelRationale?.decisionLogWithheld).toBe(true);
    expect(trace.modelRationale?.decisionLog).toBeUndefined();
    expect(JSON.stringify(trace)).not.toContain("@vault");
  });

  it("records failed runs and can be switched off", async () => {
    const traces = new GenerationTraceStore();
    const broken: UiComposerEngine = {
      mode: "deterministic",
      async compose() {
        throw new Error("template engine exploded");
      },
    };
    const app = makeApp(broken, traces);
    const res = await generate(app, { prompt: "Anything at all here", deliveryMode: "hosted-bundle" });
    expect(res.status).toBe(500);
    const [summary] = traces.list();
    expect(summary?.status).toBe("failed");
    expect(traces.get(summary!.traceId)?.failure?.code).toBe("ERR_SYNTH_FAILED");

    const off = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      traceStore: false,
    });
    const disabled = await off.request("/admin/traces", { headers: adminHeaders });
    expect(disabled.status).toBe(404);
    expect(((await disabled.json()) as { code: string }).code).toBe("ERR_TRACE_DISABLED");
    const notFound = await app.request("/admin/traces/trc_doesnotexist", { headers: adminHeaders });
    expect(notFound.status).toBe(404);
  });
});
