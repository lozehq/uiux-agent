import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import {
  DiagnosticEnvelopeSchema,
  type TenantPolicy,
} from "@uiux-agent/schema";
import {
  createUiuxApp,
  loadServerSecurityConfig,
} from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");

const ADMIN_KEY = "test-admin-key-0001";
const SIGNING_SECRET = "test-signing-secret-0001";
const TENANT_KEY = "test-tenant-key-0001";

function tenant(maxUniqueComponentsPerHour = 2): TenantPolicy {
  return {
    tenantId: "security-test-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour,
  };
}

function productionEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    UIUX_TENANT_KEYS_JSON: JSON.stringify([
      {
        ...tenant(30),
        apiKey: "production-tenant-key-0001",
      },
    ]),
    UIUX_ADMIN_KEY: "production-admin-key-0001",
    UIUX_SIGNING_SECRET: "production-signing-secret-0001",
    ...overrides,
  };
}

function countingComposer(): {
  engine: UiComposerEngine;
  calls: () => number;
} {
  const delegate = new DeterministicTemplateComposer();
  let calls = 0;
  return {
    engine: {
      mode: "deterministic",
      compose: async (input) => {
        calls += 1;
        return delegate.compose(input);
      },
    },
    calls: () => calls,
  };
}

describe("Step 2: production security configuration", () => {
  it("requires every production secret and names only the missing setting", () => {
    for (const name of [
      "UIUX_TENANT_KEYS_JSON",
      "UIUX_ADMIN_KEY",
      "UIUX_SIGNING_SECRET",
    ]) {
      const env = productionEnv();
      delete env[name];
      expect(() => loadServerSecurityConfig(env)).toThrow(name);
    }
  });

  it("rejects known development defaults in production", () => {
    expect(() =>
      loadServerSecurityConfig(
        productionEnv({ UIUX_ADMIN_KEY: "uiux_admin_dev_key" }),
      ),
    ).toThrow("UIUX_ADMIN_KEY");

    expect(() =>
      loadServerSecurityConfig(
        productionEnv({
          UIUX_SIGNING_SECRET: "dev-signing-secret-change-in-production",
        }),
      ),
    ).toThrow("UIUX_SIGNING_SECRET");

    expect(() =>
      loadServerSecurityConfig(
        productionEnv({
          UIUX_TENANT_KEYS_JSON: JSON.stringify([
            { ...tenant(30), apiKey: "uiux_client_dev_key" },
          ]),
        }),
      ),
    ).toThrow("UIUX_TENANT_KEYS_JSON");

    for (const apiKey of [
      "uiux_admin_dev_key",
      "dev-signing-secret-change-in-production",
    ]) {
      expect(() =>
        loadServerSecurityConfig(
          productionEnv({
            UIUX_TENANT_KEYS_JSON: JSON.stringify([
              { ...tenant(30), apiKey },
            ]),
          }),
        ),
      ).toThrow("UIUX_TENANT_KEYS_JSON");
    }
  });

  it("accepts explicit production values and preserves non-production development defaults", () => {
    const production = loadServerSecurityConfig(productionEnv());
    expect(production.adminKey).toBe("production-admin-key-0001");
    expect(production.signingSecret).toBe("production-signing-secret-0001");
    expect(production.tenants[0]?.apiKey).toBe("production-tenant-key-0001");

    const development = loadServerSecurityConfig({ NODE_ENV: "development" });
    expect(development.tenants[0]?.tenantId).toBe("tenant-dev");
    expect(development.adminKey).toBe("uiux_admin_dev_key");
    expect(development.signingSecret).toBe("dev-signing-secret-change-in-production");
  });

  it("rejects malformed or empty tenant configuration without echoing secret values", () => {
    expect(() =>
      loadServerSecurityConfig(
        productionEnv({ UIUX_TENANT_KEYS_JSON: "not-json" }),
      ),
    ).toThrow();
    expect(() =>
      loadServerSecurityConfig(
        productionEnv({ UIUX_TENANT_KEYS_JSON: "[]" }),
      ),
    ).toThrow();

    const malformedWithSecret = productionEnv({
      UIUX_TENANT_KEYS_JSON: '{"apiKey":"production-tenant-key-0001"',
    });
    expect(() => loadServerSecurityConfig(malformedWithSecret)).toThrow(
      "UIUX_TENANT_KEYS_JSON",
    );
    try {
      loadServerSecurityConfig(malformedWithSecret);
    } catch (error) {
      expect(String(error)).toContain("UIUX_TENANT_KEYS_JSON");
      expect(String(error)).not.toContain("production-tenant-key-0001");
    }

    const missingAdmin = productionEnv({ UIUX_ADMIN_KEY: "" });
    expect(() => loadServerSecurityConfig(missingAdmin)).toThrow(
      "UIUX_ADMIN_KEY",
    );
    try {
      loadServerSecurityConfig(missingAdmin);
    } catch (error) {
      expect(String(error)).not.toContain("production-tenant-key-0001");
      expect(String(error)).not.toContain("production-signing-secret-0001");
    }
  });
});

describe("Step 2: /v1/generate exposure ceiling", () => {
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

  function createHarness(
    maxUnique = 2,
    engine?: UiComposerEngine,
    allowSpecializedExport = false,
  ) {
    const artifactStore = new PreviewArtifactStore();
    const app = createUiuxApp({
      store,
      retriever,
      composer: engine ?? new DeterministicTemplateComposer(),
      tenants: [{ ...tenant(maxUnique), allowSpecializedExport }],
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.security",
      artifactStore,
    });
    return { app, artifactStore };
  }

  async function generate(
    app: ReturnType<typeof createUiuxApp>,
    body: Record<string, unknown>,
  ) {
    return app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
        "x-trace-id": "trace-security-test",
      },
      body: JSON.stringify({
        namespace: "default",
        prompt: "Build a polished interactive AI product page",
        deliveryMode: "hosted-bundle",
        ...body,
      }),
    });
  }

  it("blocks explicit component IDs before invoking the composer", async () => {
    const counter = countingComposer();
    const { app } = createHarness(2, counter.engine);
    const response = await generate(app, {
      componentIds: [
        "aurora-hero-stage",
        "spotlight-bento",
        "kinetic-command-palette",
      ],
    });

    expect(response.status).toBe(429);
    expect(counter.calls()).toBe(0);
    const body = DiagnosticEnvelopeSchema.parse(await response.json());
    expect(body).toMatchObject({
      code: "ERR_GW_EXPOSURE_CAP",
      error: "enumeration_blocked",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
      targetRef: { namespace: "default" },
      traceId: "trace-security-test",
    });
    expect(response.headers.get("x-trace-id")).toBe("trace-security-test");
  });

  it("deduplicates repeated generation of the same component", async () => {
    const { app } = createHarness(2);

    const first = await generate(app, { componentIds: ["aurora-hero-stage"] });
    expect(first.status).toBe(201);
    const repeated = await generate(app, { componentIds: ["aurora-hero-stage"] });
    expect(repeated.status).toBe(201);
    const second = await generate(app, { componentIds: ["spotlight-bento"] });
    expect(second.status).toBe(201);

    const third = await generate(app, { componentIds: ["kinetic-command-palette"] });
    expect(third.status).toBe(429);
    const body = DiagnosticEnvelopeSchema.parse(await third.json());
    expect(body.code).toBe("ERR_GW_EXPOSURE_CAP");
  });

  it("checks actual used capabilities and blocks artifact creation on post-check failure", async () => {
    const counter = countingComposer();
    const { app, artifactStore } = createHarness(2, counter.engine, true);
    const response = await generate(app, {
      prompt: "interactive UI motion",
      componentIds: undefined,
      deliveryMode: "specialized-export",
    });

    expect(response.status).toBe(429);
    expect(counter.calls()).toBe(1);
    expect(artifactStore.size()).toBe(0);
    const raw = (await response.json()) as Record<string, unknown>;
    expect(raw["previewUrl"]).toBeUndefined();
    expect(raw["specializedExport"]).toBeUndefined();
    const body = DiagnosticEnvelopeSchema.parse(raw);
    expect(body).toMatchObject({
      code: "ERR_GW_EXPOSURE_CAP",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
      targetRef: { namespace: "default" },
      traceId: "trace-security-test",
    });
  });
  it("counts both requested and composer-selected capabilities when they differ", async () => {
    const delegate = new DeterministicTemplateComposer();
    let calls = 0;
    const engine: UiComposerEngine = {
      mode: "deterministic",
      compose: async (input) => {
        calls += 1;
        return delegate.compose({
          ...input,
          request: {
            ...input.request,
            componentIds: ["kinetic-command-palette"],
          },
        });
      },
    };
    const { app, artifactStore } = createHarness(1, engine);
    const response = await generate(app, {
      componentIds: ["aurora-hero-stage"],
    });

    expect(response.status).toBe(429);
    expect(calls).toBe(1);
    expect(artifactStore.size()).toBe(0);
    const body = DiagnosticEnvelopeSchema.parse(await response.json());
    expect(body.code).toBe("ERR_GW_EXPOSURE_CAP");
  });
});
