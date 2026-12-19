import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DesignTokenSystemSchema, GenerateUiRequestSchema } from "@uiux-agent/schema";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { ClaudeUiComposer, DeterministicTemplateComposer, HOST_RUNTIME_IMPORT, serializeDesignTokenCss } from "@uiux-agent/composer";
import { buildDesignBrief, resolveRequestTheme } from "../packages/composer/src/design-brief.js";
import { preparePlanningContext } from "../packages/composer/src/plane-a/planning-context.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseline = () => DesignTokenSystemSchema.parse({
  ...JSON.parse(readFileSync(path.join(root, "fixtures/tokens/design-tokens.json"), "utf8")),
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const request = (surface?: string, primary?: string, prompt = "Build a workspace") =>
  GenerateUiRequestSchema.parse({ prompt, ...(surface || primary ? { customizations: { brandColors: { surface, primary } } } : {}) });

describe("request-local effective theme", () => {
  it("preserves exact namespace token shape when no valid theme override is requested", () => {
    const tokens = baseline();
    for (const input of [request(), request("url(https://evil.test)"), request(undefined, undefined, "A dark workspace")]) {
      const effective = resolveRequestTheme(input, tokens);
      expect(effective).toEqual(tokens);
      expect(effective).not.toBe(tokens);
    }
  });

  it("keeps absent tokens null unless a valid color or explicit mode is requested", () => {
    expect(resolveRequestTheme(request(), null)).toBeNull();
    expect(resolveRequestTheme(request("var(--evil)"), null)).toBeNull();
    expect(resolveRequestTheme(request(undefined, "#123456"), null)).not.toBeNull();
    expect(resolveRequestTheme(request(undefined, undefined, "A dark workspace"), null)).not.toBeNull();
  });

  it("changes dark namespace to light consistently without mutating it", () => {
    const original = baseline();
    const snapshot = structuredClone(original);
    const effective = resolveRequestTheme(request("#faf9f6", "#234a78"), original)!;
    expect(effective.cssRootVariables["--surface-canvas"]).toBe("#faf9f6");
    expect(effective.cssRootVariables["--text-primary"]).toBe("#0f172a");
    expect(effective.cssRootVariables["--surface-elevated"]).toBe("#ffffff");
    expect(effective.cssRootVariables["--accent-primary"]).toBe("#234a78");
    for (const entries of Object.values(effective.domains)) {
      for (const entry of Object.values(entries)) {
        if (entry.cssVar) expect(entry.value).toBe(effective.cssRootVariables[entry.cssVar]);
      }
    }
    expect(original).toEqual(snapshot);
    expect(serializeDesignTokenCss(effective)).not.toContain("#090b10");
    const brief = buildDesignBrief(request("#faf9f6", "#234a78"), effective);
    expect(brief.paletteGuidance).toContain("#faf9f6");
    expect(brief.paletteGuidance).not.toContain("Define explicit :root");
  });

  it("switches a light baseline to dark and keeps unrequested branding", () => {
    const light = resolveRequestTheme(request("#faf9f6", "#234a78"), baseline())!;
    const dark = resolveRequestTheme(request("#101820"), light)!;
    expect(dark.cssRootVariables["--surface-canvas"]).toBe("#101820");
    expect(dark.cssRootVariables["--text-primary"]).toBe("#f5f7fb");
    expect(dark.cssRootVariables["--accent-primary"]).toBe("#234a78");
    expect(light.cssRootVariables["--surface-canvas"]).toBe("#faf9f6");
  });

  it("preserves same-mode namespace colors and resolves domain precedence", () => {
    const source = baseline();
    source.cssRootVariables["--text-primary"] = "#eeeeee";
    source.domains.color.primary!.value = "#aa7733";
    const effective = resolveRequestTheme(request("#090b10"), source)!;
    expect(effective.cssRootVariables["--text-primary"]).toBe("#eeeeee");
    expect(effective.cssRootVariables["--accent-primary"]).toBe("#aa7733");
    expect(resolveRequestTheme(request(), effective)).toEqual(effective);
  });

  it("supplies null-token defaults, obeys prompt mode, and isolates requests", () => {
    expect(resolveRequestTheme(request(), null)).toBeNull();
    expect(resolveRequestTheme(request(undefined, undefined, "A light workspace"), null)!.cssRootVariables["--text-primary"]).toBe("#0f172a");
    const source = baseline();
    resolveRequestTheme(request("#ffffff", "#123456"), source);
    expect(resolveRequestTheme(request(), source)!.cssRootVariables["--surface-canvas"]).toBe("#090b10");
  });

  it.each(["red; color:red", "</style><script>alert(1)</script>", "url(https://evil.test)", "var(--evil)", "#fff}body{display:none}", "\\72 ed"])("does not interpolate unsafe brand color %s", (value) => {
    const effective = resolveRequestTheme(request(value, value), baseline());
    expect(serializeDesignTokenCss(effective)).not.toContain(value);
    expect(buildDesignBrief(request(value, value), effective).brandColors).toEqual({});
  });

  it("exposes the effective tokens to Plane A", async () => {
    const tokens = baseline();
    const context = await preparePlanningContext(request("#faf9f6"), {
      getDesignTokens: () => tokens,
      searchCapabilities: async () => [],
      getPublicContractsByIds: () => [],
    });
    expect(context.tokens!.cssRootVariables["--surface-canvas"]).toBe("#faf9f6");
    expect(tokens.cssRootVariables["--surface-canvas"]).toBe("#090b10");
  });

  it("uses the same palette in real deterministic preview and exported page.css", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestComponentDirectory({
        sourceDir: path.join(root, "fixtures/components"),
        tokensFile: path.join(root, "fixtures/tokens/design-tokens.json"),
        namespace: "default", store, enricher: new HeuristicComponentEnricher(),
      });
      const before = store.getDesignTokens("default");
      const result = await new DeterministicTemplateComposer().compose({
        store, retriever: new HybridRetriever(store), hostSourceExport: true,
        request: GenerateUiRequestSchema.parse({
          ...request("#faf9f6", "#234a78"), componentIds: ["aurora-hero-stage"],
          hostStack: { framework: "html-css-js" }, deliveryMode: "specialized-export",
        }),
      });
      expect(result.bundle.css).toMatch(/--surface-canvas:\s*#faf9f6/);
      expect(result.bundle.css).toMatch(/--text-primary:\s*#0f172a/);
      const css = result.hostExport!.files.find(file => file.path.endsWith("/page.css"))!.contents;
      expect(css).toMatch(/--surface-canvas:\s*#faf9f6/);
      expect(css).toMatch(/--accent-primary:\s*#234a78/);
      expect(store.getDesignTokens("default")).toEqual(before);
    } finally { store.close(); }
  });

  it("passes the same palette through scripted Claude planning, synthesis, preview and export", async () => {
    type Tool = { name: string; run(input: unknown): Promise<string> };
    type Params = { model: string; tools: Tool[]; messages: Array<{ content: string }> };
    const client = { beta: { messages: { toolRunner(params: Params) {
      return { async *[Symbol.asyncIterator]() {
        const payload = JSON.parse(params.messages[0]!.content);
        expect(payload.designTokens.cssRootVariables["--surface-canvas"]).toBe("#faf9f6");
        expect(payload.designTokens.domains.color.canvas.value).toBe("#faf9f6");
        expect(payload.designBrief.paletteGuidance).toContain("#234a78");
        const tools = new Map(params.tools.map(tool => [tool.name, tool]));
        const plan = tools.get("plan_submit_blueprint");
        if (plan) {
          await plan.run({
            blueprintVersion: "1.0", title: "Theme test", intentSummary: "Request palette",
            targetFramework: "html-css-js", layoutArchetype: "landing",
            nodes: [{ nodeId: "hero", componentId: "aurora-hero-stage", region: "hero",
              title: "Hero", summary: "A hero", strategy: "reuse", rationale: "Explicit selection" }],
          });
        } else {
          const tokenReply = await tools.get("vault_read_design_tokens")!.run({});
          expect(JSON.parse(tokenReply)).toEqual(payload.designTokens);
          const markup = `<main class="page"><section data-uiux-node="hero">${payload.hostMounts[0].placeholder}</section></main>`;
          const result = JSON.parse(await tools.get("vault_submit_synthesized_ui")!.run({
            title: "Theme test", designRationale: "Use the supplied palette",
            usedCapabilities: [{ id: "aurora-hero-stage", name: "Hero", adaptations: ["Native mount"] }],
            css: ".page { display: grid; gap: 24px; }",
            appModuleTs: `${HOST_RUNTIME_IMPORT}\nconst MARKUP = ${JSON.stringify(markup)};\nexport function mountApp(root: HTMLElement) { root.innerHTML = MARKUP; mountHostNodes(root); }`,
          }));
          expect(result.status).toBe("compiled_ok");
        }
        yield { async *[Symbol.asyncIterator]() {}, async finalMessage() {
          return { model: params.model, stop_reason: "end_turn", content: [], usage: { input_tokens: 10, output_tokens: 10 } };
        } };
      } };
    } } } };
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestComponentDirectory({
        sourceDir: path.join(root, "fixtures/components"), tokensFile: path.join(root, "fixtures/tokens/design-tokens.json"),
        namespace: "default", store, enricher: new HeuristicComponentEnricher(),
      });
      const result = await new ClaudeUiComposer({ client: client as never, maxIterations: 4 }).compose({
        store, retriever: new HybridRetriever(store), hostSourceExport: true,
        request: GenerateUiRequestSchema.parse({
          ...request("#faf9f6", "#234a78"), componentIds: ["aurora-hero-stage"],
          hostStack: { framework: "html-css-js" }, deliveryMode: "specialized-export",
        }),
      });
      expect(result.bundle.css).toMatch(/--surface-canvas:\s*#faf9f6/);
      expect(result.bundle.css).toMatch(/--text-primary:\s*#0f172a/);
      const css = result.hostExport!.files.find(file => file.path.endsWith("/page.css"))!.contents;
      expect(css).toMatch(/--surface-canvas:\s*#faf9f6/);
      expect(css).toMatch(/--text-primary:\s*#0f172a/);
      expect(css).toMatch(/--accent-primary:\s*#234a78/);
    } finally { store.close(); }
  });
});
