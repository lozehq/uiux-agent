import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer } from "@uiux-agent/composer";
import {
  DiscoveryError,
  DiscoveryService,
  HybridRetriever,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { DiagnosticEnvelopeSchema, type TenantPolicy } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const serverSrcDir = path.join(rootDir, "packages", "server", "src");

const ADMIN_KEY = "layering-admin-key-0001";
const SIGNING_SECRET = "layering-signing-secret-32-bytes-0001";
const TENANT_KEY = "layering-tenant-key-0001";
const TENANTS: TenantPolicy[] = [
  {
    tenantId: "layering-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["default", "no-tokens"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 50,
  },
];

function serverSources(): Array<{ file: string; text: string }> {
  return readdirSync(serverSrcDir)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => ({ file: name, text: readFileSync(path.join(serverSrcDir, name), "utf8") }));
}

describe("Step 11: strict layering (gateway never reads storage, ingest stays offline)", () => {
  describe("static boundaries", () => {
    it("the online gateway does not import the offline ingest pipeline", () => {
      for (const { file, text } of serverSources()) {
        expect(text, file).not.toMatch(/from\s+["']@uiux-agent\/ingest["']/);
      }
      const pkg = JSON.parse(readFileSync(path.join(rootDir, "packages", "server", "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
      };
      expect(pkg.dependencies ?? {}).not.toHaveProperty("@uiux-agent/ingest");
    });

    it("gateway code reaches storage and retrieval only through Layer 3 services", () => {
      // Passing `store: deps.store` into the composer is dependency injection, not a read;
      // only direct method calls on the registry store or retriever are forbidden.
      const forbidden = [
        /\bstore\.[A-Za-z]+\s*\(/,
        /\bretriever\.[A-Za-z]+\s*\(/,
      ];
      for (const { file, text } of serverSources()) {
        for (const pattern of forbidden) {
          expect(text, `${file} matches ${pattern}`).not.toMatch(pattern);
        }
      }
    });
  });

  describe("DISC service and gateway behaviour", () => {
    let store: SqliteRegistryStore;
    let discovery: DiscoveryService;
    let app: ReturnType<typeof createUiuxApp>;

    beforeAll(async () => {
      store = new SqliteRegistryStore(":memory:");
      await ingestComponentDirectory({
        sourceDir: path.join(rootDir, "fixtures", "components"),
        tokensFile: path.join(rootDir, "fixtures", "tokens", "design-tokens.json"),
        namespace: "default",
        store,
        enricher: new HeuristicComponentEnricher(),
      });
      const retriever = new HybridRetriever(store);
      discovery = new DiscoveryService(store, retriever);
      app = createUiuxApp({
        store,
        retriever,
        composer: new DeterministicTemplateComposer(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });
    });

    afterAll(() => store.close());

    it("reports missing tokens and unknown token domains as DISC errors", () => {
      expect(() => discovery.getTokens("no-tokens")).toThrow(DiscoveryError);
      try {
        discovery.getTokens("no-tokens");
      } catch (error) {
        expect(error).toBeInstanceOf(DiscoveryError);
        expect((error as DiscoveryError).details).toMatchObject({
          code: "ERR_DISC_TOKENS_NOT_FOUND",
          httpStatus: 404,
          targetRef: { namespace: "no-tokens" },
        });
      }
      try {
        discovery.getTokens("default", "nonexistent");
        expect.unreachable();
      } catch (error) {
        expect((error as DiscoveryError).details).toMatchObject({
          code: "ERR_DISC_INVALID_TOKEN_DOMAIN",
          httpStatus: 400,
          targetRef: { namespace: "default", field: "domain" },
        });
      }
      const all = discovery.getTokens("default");
      expect(all).toHaveProperty("domains");
    });

    it("filters exposure candidates to real registry assets and returns only public summaries", async () => {
      const taxonomy = discovery.getTaxonomy("default");
      expect(taxonomy.totalCapabilities).toBeGreaterThan(0);
      const search = await discovery.searchCapabilities({ query: "pricing", namespace: "default", limit: 3 });
      const realId = search.cards[0]?.contract.id;
      expect(realId).toBeTruthy();

      expect(discovery.filterKnownCapabilityIds("default", [realId!, "create-virtual-node", "missing-id"])).toEqual([realId]);
      const summary = discovery.getPublicSummary("default", realId!);
      expect(typeof summary).toBe("string");
      expect(discovery.getPublicSummary("default", "missing-id")).toBeUndefined();

      const serialized = JSON.stringify({ taxonomy, search });
      expect(serialized).not.toMatch(/sourceFiles|sourceCode|@vault|extensionGuide/);
    });

    it("no longer serves online ingestion", async () => {
      const res = await app.request("/admin/ingest", {
        method: "POST",
        headers: { "x-admin-key": ADMIN_KEY, "content-type": "application/json" },
        body: JSON.stringify({ sourceDir: path.join(rootDir, "fixtures", "components"), namespace: "default" }),
      });
      expect(res.status).toBe(404);
      const body = DiagnosticEnvelopeSchema.parse(await res.json());
      expect(body.code).toBe("ERR_GW_NOT_FOUND");
    });

    it("keeps the admin audit feed working through the guard", async () => {
      await app.request("/v1/taxonomy?namespace=default", { headers: { authorization: `Bearer ${TENANT_KEY}` } });
      const res = await app.request("/admin/audit?limit=10", { headers: { "x-admin-key": ADMIN_KEY } });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { events: Array<{ action: string }> };
      expect(body.events.some((event) => event.action === "taxonomy.read")).toBe(true);
    });
  });
});
