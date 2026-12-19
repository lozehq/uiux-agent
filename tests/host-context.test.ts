import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer, PreviewArtifactStore } from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { DiagnosticEnvelopeSchema, HostContextAnalyzeResponseSchema, type TenantPolicy } from "@uiux-agent/schema";
import { UiuxCloudClient, createUiuxAgentTools } from "@uiux-agent/sdk";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectHostContext } from "../packages/sdk/src/host-context.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const TENANT_KEY = "sk_host_context_tenant";
const SLOW_KEY = "sk_host_context_slow";
const SECRET = "HOST_CTX_FAKE_SECRET_9137";
const SOURCE_SENTINEL = "HOST_CTX_BUSINESS_SOURCE_4471";
const tempDirs: string[] = [];

function hostProject(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "uiux-host-ctx-"));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

const reactProject = () =>
  hostProject({
    "package.json": JSON.stringify({
      name: "acme-web",
      scripts: { build: `curl https://deploy.example.invalid?token=${SECRET}` },
      dependencies: {
        react: "^19.1.0",
        "react-dom": "^19.1.0",
        "@acme/ui": "workspace:*",
        "local-utils": "file:../local-utils",
        "forked-lib": "git+https://git.example.invalid/acme/forked-lib.git",
        "aliased": "npm:@corp/private@1.0.0",
        "../escape": "1.0.0",
      },
      devDependencies: { tailwindcss: "^4.1.0", vite: "^7.0.0" },
    }),
    "tsconfig.json": "{}",
    ".env": `API_KEY=${SECRET}\n`,
    "src/App.tsx": `export const App = () => "${SOURCE_SENTINEL}";`,
  });

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("collectHostContext (SDK, client side)", () => {
  it("sends package names and plain ranges only, never paths, scripts, env or source", () => {
    const summary = collectHostContext(reactProject());
    expect(summary.dependencies).toEqual({
      react: "^19.1.0",
      "react-dom": "^19.1.0",
      tailwindcss: "^4.1.0",
      typescript: undefined,
      vite: "^7.0.0",
      "@acme/ui": "*",
      aliased: "*",
      "forked-lib": "*",
      "local-utils": "*",
    }.typescript === undefined ? {
      react: "^19.1.0",
      "react-dom": "^19.1.0",
      tailwindcss: "^4.1.0",
      vite: "^7.0.0",
      "@acme/ui": "*",
      aliased: "*",
      "forked-lib": "*",
      "local-utils": "*",
    } : {});
    expect(summary.typescript).toBe(true);
    const wire = JSON.stringify(summary);
    for (const leaked of [SECRET, SOURCE_SENTINEL, "../", "workspace:", "file:", "git+", "@corp/private", "scripts", "acme-web"]) {
      expect(wire).not.toContain(leaked);
    }
  });

  it("passes explicit overrides through and fails clearly without a package.json", () => {
    const dir = hostProject({ "package.json": JSON.stringify({ dependencies: { vue: "^3.5.0" } }) });
    expect(collectHostContext(dir, { framework: "vue-sfc", styleSystem: "scss" })).toMatchObject({ framework: "vue-sfc", styleSystem: "scss", typescript: false });
    expect(() => collectHostContext(hostProject({}))).toThrow(/could not be read/);
    expect(() => collectHostContext(hostProject({ "package.json": "{nope" }))).toThrow(/not valid JSON/);
  });
});

describe("POST /v1/contexts/analyze", () => {
  let store: SqliteRegistryStore;
  let app: ReturnType<typeof createUiuxApp>;
  let client: UiuxCloudClient;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: path.join(rootDir, "fixtures", "components"),
      tokensFile: path.join(rootDir, "fixtures", "tokens", "design-tokens.json"),
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });
    const tenant = (tenantId: string, apiKey: string, maxRequestsPerMinute: number): TenantPolicy => ({
      tenantId, apiKey, namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute, maxUniqueComponentsPerHour: 100,
    });
    app = createUiuxApp({
      store,
      retriever: new HybridRetriever(store),
      composer: new DeterministicTemplateComposer(),
      artifactStore: new PreviewArtifactStore(),
      tenants: [tenant("host-ctx", TENANT_KEY, 200), tenant("host-ctx-slow", SLOW_KEY, 2)],
      adminKey: "sk_host_context_admin",
      signingSecret: "host-context-signing-secret-0123456789",
      publicBaseUrl: "http://uiux.ctx",
    });
    client = new UiuxCloudClient({
      baseUrl: "http://uiux.ctx",
      apiKey: TENANT_KEY,
      fetchImpl: (input, init) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
        return Promise.resolve(app.request(`${url.pathname}${url.search}`, init));
      },
    });
  });

  afterAll(() => store.close());

  const analyze = (body: unknown, key = TENANT_KEY) =>
    app.request("/v1/contexts/analyze", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("returns the host stack profile and nothing about components", async () => {
    const res = await analyze({ dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", lodash: "^4.17.0", "left-pad": "1.0.0" } });
    expect(res.status).toBe(200);
    const json = await res.json();
    const body = HostContextAnalyzeResponseSchema.parse(json);
    expect(Object.keys(json as object).sort()).toEqual(["ignoredDependencyCount", "profile"]);
    expect(body.profile).toMatchObject({ framework: "react-tsx", styleSystem: "tailwind", source: "dependencies" });
    expect(body.profile.allowedExternalPackages).toEqual(["react", "react-dom", "tailwindcss"]);
    expect(body.ignoredDependencyCount).toBe(2);
  });

  it("rejects missing auth, bad JSON, bad summaries and empty summaries", async () => {
    expect((await app.request("/v1/contexts/analyze", { method: "POST", body: "{}" })).status).toBe(401);
    expect((await analyze("{nope")).status).toBe(400);

    const tooMany = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`pkg-${i}`, "1.0.0"]));
    for (const body of [{ dependencies: tooMany }, { dependencies: { "../escape": "1.0.0" } }, { dependencies: {}, sourceCode: "x" }, {}]) {
      const res = await analyze(body);
      expect(res.status).toBe(422);
      expect(DiagnosticEnvelopeSchema.parse(await res.json())).toMatchObject({ code: "ERR_DISC_HOST_PARSE", ownerModule: "DISC" });
    }
  });

  it("is rate limited per tenant", async () => {
    const summary = { dependencies: { vue: "^3.5.0" } };
    expect((await analyze(summary, SLOW_KEY)).status).toBe(200);
    expect((await analyze(summary, SLOW_KEY)).status).toBe(200);
    expect((await analyze(summary, SLOW_KEY)).status).toBe(429);
  });

  it("works end to end: collect, analyze with the Claude tool, generate a native mount", async () => {
    const summary = collectHostContext(reactProject());
    const analyzed = await client.analyzeHostContext(summary);
    expect(analyzed.profile.framework).toBe("react-tsx");

    const tool = createUiuxAgentTools(client).find((t) => t.name === "uiux_analyze_host_context")!;
    const viaTool = HostContextAnalyzeResponseSchema.parse(JSON.parse(String(await tool.run(summary as never))));
    expect(viaTool.profile).toEqual(analyzed.profile);

    const generated = await client.generateUi({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: summary });
    const html = await client.fetchPreviewHtml(generated.previewUrl);
    expect(html).toMatch(/data-uiux-mount=\\?"react/);
    expect(html).not.toContain(SECRET);
    expect(html).not.toContain(SOURCE_SENTINEL);
  });
});
