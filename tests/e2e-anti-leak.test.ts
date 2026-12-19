import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer } from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import type { TenantPolicy } from "@uiux-agent/schema";
import {
  UiuxApiError,
  UiuxCloudClient,
  createUiuxAgentTools,
} from "@uiux-agent/sdk";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");

const ADMIN_KEY = "test_admin_secret_key";
const SIGNING_SECRET = "test_hmac_signing_secret_32_bytes_long";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "tenant-standard",
    apiKey: "sk_standard_tenant_key_001",
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 20,
  },
  {
    tenantId: "tenant-enterprise",
    apiKey: "sk_enterprise_tenant_key_002",
    namespaces: ["default"],
    allowSpecializedExport: true,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 50,
  },
  {
    tenantId: "tenant-tight-harvest",
    apiKey: "sk_tight_harvest_key_003",
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 2,
  },
];

describe("UIUX-Agent Dual-Plane Cloud Hub & Anti-Leak E2E", () => {
  let store: SqliteRegistryStore;
  let retriever: HybridRetriever;
  let app: ReturnType<typeof createUiuxApp>;
  let standardClient: UiuxCloudClient;
  let enterpriseClient: UiuxCloudClient;
  let tightClient: UiuxCloudClient;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    retriever = new HybridRetriever(store);

    const summary = await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });

    expect(summary.tokensUpdated).toBe(true);
    expect(summary.ingestedSharedModules).toContain("lib/cn.ts");
    expect(summary.ingestedComponents).toHaveLength(5);

    app = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.local",
    });

    const inProcessFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const normalizedPath = url.replace(/^https?:\/\/uiux\.local/, "");
      return app.request(normalizedPath, init);
    };

    standardClient = new UiuxCloudClient({
      baseUrl: "http://uiux.local",
      apiKey: "sk_standard_tenant_key_001",
      fetchImpl: inProcessFetch,
    });
    enterpriseClient = new UiuxCloudClient({
      baseUrl: "http://uiux.local",
      apiKey: "sk_enterprise_tenant_key_002",
      fetchImpl: inProcessFetch,
    });
    tightClient = new UiuxCloudClient({
      baseUrl: "http://uiux.local",
      apiKey: "sk_tight_harvest_key_003",
      fetchImpl: inProcessFetch,
    });
  });

  afterAll(() => {
    store.close();
  });

  it("skips unchanged components on incremental re-ingest and resolves transitive internal deps in Plane B", async () => {
    const secondRun = await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });

    expect(secondRun.ingestedComponents).toHaveLength(0);
    expect(secondRun.skippedUnchanged).toHaveLength(5);

    const closure = store.getPrivateBundleClosure("default", ["spotlight-bento"]);
    expect(closure.components).toHaveLength(1);
    expect(closure.sharedModules.map((m) => m.relativePath)).toContain("lib/cn.ts");
    expect(closure.missingInternalDeps).toHaveLength(0);
    expect(closure.components[0]?.sourceFiles[0]?.content).toContain(
      "VAULT_PROPRIETARY_KERNEL_SENTINEL_SPOTLIGHT_BENTO",
    );
  });

  it("supports multi-framework taxonomy & bilingual Chinese/English hybrid retrieval with ZERO source leakage", async () => {
    const taxonomy = await standardClient.getTaxonomy("default");
    expect(taxonomy.totalCapabilities).toBe(5);
    expect(taxonomy.frameworks).toMatchObject({
      "react-tsx": 3,
      "vue-sfc": 1,
      "html-css-js": 1,
    });

    const zhBento = await standardClient.searchCapabilities({
      query: "聚光灯 便当网格 鼠标追踪",
      limit: 3,
    });
    expect(zhBento.cards[0]?.contract.id).toBe("spotlight-bento");

    const zhCmd = await standardClient.searchCapabilities({
      query: "快捷键 命令面板 模糊搜索",
      limit: 3,
    });
    expect(zhCmd.cards[0]?.contract.id).toBe("kinetic-command-palette");

    const zhPricing = await standardClient.searchCapabilities({
      query: "SaaS 定价方案 计费周期切换",
      limit: 3,
    });
    expect(zhPricing.cards[0]?.contract.id).toBe("morphing-pricing-matrix");

    const vueFiltered = await standardClient.searchCapabilities({
      query: "拖拽 看板 任务",
      filters: { framework: "vue-sfc" },
    });
    expect(vueFiltered.cards).toHaveLength(1);
    expect(vueFiltered.cards[0]?.contract.id).toBe("elastic-kanban-board");

    // Token-budget trimming check
    const tightBudget = await standardClient.searchCapabilities({
      query: "interactive glow motion UI cards",
      limit: 5,
      maxTokens: 500,
    });
    expect(tightBudget.cards.length).toBeGreaterThanOrEqual(1);
    expect(tightBudget.truncatedByTokenBudget).toBe(true);

    // STRICT ANTI-LEAK CHECK across ALL Plane A outputs
    const tokens = await standardClient.getDesignTokens();
    const combinedPlaneA = JSON.stringify({
      taxonomy,
      zhBento,
      zhCmd,
      zhPricing,
      vueFiltered,
      tokens,
    });
    expect(combinedPlaneA).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");
    expect(combinedPlaneA).not.toContain("sourceFiles");
    expect(combinedPlaneA).not.toContain("extensionGuide");
  });

  it("enforces auth, namespace isolation, wildcard dump blocking, and catalog-harvesting ceilings", async () => {
    // 1. Missing auth -> 401
    const unauthRes = await app.request("/v1/taxonomy");
    expect(unauthRes.status).toBe(401);

    // 2. Unauthorized namespace -> 403
    await expect(standardClient.getTaxonomy("secret-internal-ns")).rejects.toMatchObject({
      status: 403,
    });

    // 3a. Single-char probe rejected by schema min-length (400 validation_error)
    await expect(
      standardClient.searchCapabilities({ query: "*" }),
    ).rejects.toMatchObject({
      status: 400,
      code: "ERR_GW_VALIDATION",
    });

    // 3b. Wildcard catalog dump queries -> 400 scraping_blocked
    for (const badQuery of ["**", "list all components", "全部组件"]) {
      await expect(
        standardClient.searchCapabilities({ query: badQuery }),
      ).rejects.toMatchObject({
        status: 400,
        code: "ERR_GW_SCRAPING_BLOCKED",
      });
    }

    // 4. Unique capability exposure ceiling (maxUniqueComponentsPerHour = 2)
    await tightClient.searchCapabilities({ query: "聚光灯 便当网格", limit: 1 });
    await expect(
      tightClient.searchCapabilities({ query: "interactive UI motion", limit: 5 }),
    ).rejects.toMatchObject({
      status: 429,
      code: "ERR_GW_EXPOSURE_CAP",
    });
  });

  it("synthesizes Level-1 esbuild minified hosted previews with signed tickets and blocks unauthorized Level-2 exports", async () => {
    // Standard tenant CANNOT request Level-2 specialized export
    await expect(
      standardClient.generateUi({
        prompt: "打造一个暗黑极光风格 AI 产品首页，带聚光灯 Bento 网格与快捷键搜索",
        componentIds: ["aurora-hero-stage", "spotlight-bento"],
        deliveryMode: "specialized-export",
      }),
    ).rejects.toBeInstanceOf(UiuxApiError);

    // Standard tenant succeeds with Level-1 hosted-bundle
    const generated = await standardClient.generateUi({
      prompt: "打造一个暗黑极光风格 AI 产品首页，带聚光灯 Bento 网格与快捷键搜索",
      componentIds: ["aurora-hero-stage", "spotlight-bento", "kinetic-command-palette"],
      customizations: {
        brandColors: { primary: "#7c3aed", accent: "#06b6d4" },
        motionIntensity: "expressive",
      },
      deliveryMode: "hosted-bundle",
      targetTitle: "Nova AI Studio",
    });

    expect(generated.deliveryMode).toBe("hosted-bundle");
    expect(generated.specializedExport).toBeUndefined();
    expect(generated.bundleStats.minified).toBe(true);
    expect(generated.bundleStats.jsBytes).toBeGreaterThan(100);
    expect(generated.previewUrl).toContain("/v1/previews/");

    // Unsigned or tampered preview ticket is rejected (401)
    const noTicketRes = await app.request(`/v1/previews/${generated.artifactId}`);
    expect(noTicketRes.status).toBe(401);

    const badTicketRes = await app.request(
      `/v1/previews/${generated.artifactId}?ticket=tampered.signature`,
    );
    expect(badTicketRes.status).toBe(401);

    // Valid signed preview URL serves self-contained compiled HTML without vault sentinels
    const html = await standardClient.fetchPreviewHtml(generated.previewUrl);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Nova AI Studio");
    expect(html).toContain("Content-Security-Policy");
    expect(html).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");

    // Enterprise tenant CAN use Level-2 specialized export, with internal @vault comments stripped + watermark added
    const exported = await enterpriseClient.generateUi({
      prompt: "生成 SaaS 定价与特性展示页特化代码",
      componentIds: ["morphing-pricing-matrix"],
      deliveryMode: "specialized-export",
    });

    expect(exported.specializedExport?.strippedVaultMetadata).toBe(true);
    expect(exported.specializedExport?.watermarkId).toMatch(/^uiux-wm-[a-f0-9]{16}$/);
    expect(exported.specializedExport?.code).not.toContain("@vault");
    expect(exported.specializedExport?.code).toContain("UIUX Cloud Specialized Export");
  });

  it("exposes ready-to-plug Claude betaZodTool adapters with eager_input_streaming enabled", async () => {
    const tools = createUiuxAgentTools(standardClient);
    expect(tools).toHaveLength(9);
    for (const tool of tools) {
      expect(tool.eager_input_streaming).toBe(true);
    }

    const searchTool = tools.find((t) => t.name === "uiux_search_capabilities");
    expect(searchTool).toBeDefined();
    const rawResult = await searchTool!.run({
      query: "aurora hero landing",
      limit: 2,
      maxTokens: 2000,
    });
    const parsed = JSON.parse(String(rawResult)) as { cards: Array<{ contract: { id: string } }> };
    expect(parsed.cards[0]?.contract.id).toBe("aurora-hero-stage");
  });

  it("isolates Admin endpoints and records security audit trail", async () => {
    const forbiddenRes = await app.request("/admin/audit", {
      headers: { authorization: "Bearer sk_enterprise_tenant_key_002" },
    });
    expect(forbiddenRes.status).toBe(403);

    const auditRes = await app.request("/admin/audit?limit=50", {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    expect(auditRes.status).toBe(200);
    const body = (await auditRes.json()) as {
      events: Array<{ action: string; status: string }>;
    };
    expect(body.events.some((e) => e.action === "guard.blocked")).toBe(true);
    expect(body.events.some((e) => e.action === "ui.generate" && e.status === "allowed")).toBe(true);
  });
});
