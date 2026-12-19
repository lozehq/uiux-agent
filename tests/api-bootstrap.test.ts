import { createRequire } from "node:module";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DeterministicTemplateComposer } from "@uiux-agent/composer";
import { AntiScrapingGuard, HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  BootstrapResponseSchema, ServiceIndexSchema, DiagnosticEnvelopeSchema,
  CapabilitySearchRequestSchema, CreateDesignSessionRequestSchema, GenerateUiRequestSchema,
  HostStackSummarySchema, SessionGenerateRequestSchema, SessionPatchRequestSchema,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";

// Deliberately no SDK import: the caller starts with only an origin and tenant key.
const serve = createRequire(new URL("../packages/server/package.json", import.meta.url))("@hono/node-server").serve;
const KEY = "bootstrap-tenant-key";
const OTHER_KEY = "bootstrap-other-key";
const LIMITED_KEY = "bootstrap-limited-key";
const ADMIN = "bootstrap-separate-admin-key";
const SIGNING = "bootstrap-private-signing-secret";
const requestHeaders = (key = KEY) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });

describe("API address + key discovery and HTTP-only production", () => {
  let store: SqliteRegistryStore;
  let sessions: SqliteDesignSessionStore;
  let server: Server;
  let base: string;
  let app: ReturnType<typeof createUiuxApp>;
  let guard: AntiScrapingGuard;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    sessions = new SqliteDesignSessionStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: fileURLToPath(new URL("../fixtures/components", import.meta.url)),
      tokensFile: fileURLToPath(new URL("../fixtures/tokens/design-tokens.json", import.meta.url)),
      namespace: "workspace", store, enricher: new HeuristicComponentEnricher(),
    });
    await new Promise<void>(resolve => {
      server = serve({ hostname: "127.0.0.1", port: 0, fetch: (req: Request) => app.fetch(req) }, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    guard = new AntiScrapingGuard(store);
    app = createUiuxApp({
      store, sessionStore: sessions, retriever: new HybridRetriever(store), guard,
      composer: new DeterministicTemplateComposer(), publicBaseUrl: base, jobHeartbeatMs: 10,
      tenants: [
        { tenantId: "bootstrap-a", apiKey: KEY, namespaces: ["workspace"], allowSpecializedExport: false, allowHostSourceExport: false, maxRequestsPerMinute: 100, maxUniqueComponentsPerHour: 20 },
        { tenantId: "bootstrap-b", apiKey: OTHER_KEY, namespaces: ["other-private-namespace"], allowSpecializedExport: true, allowHostSourceExport: true, maxRequestsPerMinute: 100, maxUniqueComponentsPerHour: 30 },
        { tenantId: "bootstrap-limited", apiKey: LIMITED_KEY, namespaces: ["workspace"], allowSpecializedExport: false, maxRequestsPerMinute: 1, maxUniqueComponentsPerHour: 5 },
        { tenantId: "bootstrap-wildcard", apiKey: "bootstrap-wildcard-key", namespaces: ["*"], allowSpecializedExport: false, allowHostSourceExport: true, maxRequestsPerMinute: 10, maxUniqueComponentsPerHour: 5 },
      ],
      adminKey: ADMIN, signingSecret: SIGNING,
    });
  });
  afterAll(async () => {
    server?.closeAllConnections();
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    sessions?.close(); store?.close();
  });

  async function getJson(path: string, key?: string) {
    const response = await fetch(new URL(path, base), { ...(key ? { headers: requestHeaders(key) } : {}), signal: AbortSignal.timeout(10_000) });
    const body = await response.json();
    return { response, body };
  }

  it("provides a public, constant entry without credentials or catalog enumeration", async () => {
    const { response, body } = await getJson("/");
    expect(response.status).toBe(200);
    expect(ServiceIndexSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ service: "uiux-agent-cloud", apiVersion: "v1", sdkRequired: false,
      links: { bootstrap: "/v1/bootstrap", openapi: "/openapi.json" },
      authentication: { header: "Authorization", scheme: "Bearer", alternativeHeader: "x-api-key" } });
    expect(JSON.stringify(body)).not.toMatch(/workspace|other-private-namespace|bootstrap-.*key|sourceFiles|privateVault|sourceRepo/);
    expect((await getJson("/?apiKey=" + KEY)).body).toEqual(body);
  });

  it.each(["/v1/bootstrap", "/openapi.json"])("requires a tenant key on %s, not an admin or query-string key", async path => {
    for (const key of [undefined, "invalid-key", ADMIN]) {
      const { response, body } = await getJson(path, key);
      expect(response.status).toBe(401);
      expect(DiagnosticEnvelopeSchema.parse(body)).toMatchObject({ ownerModule: "GW", faultDomain: "auth" });
    }
    const response = await fetch(`${base}${path}?apiKey=${KEY}`, { headers: { "x-admin-key": ADMIN } });
    expect(response.status).toBe(401);
  });

  it("describes only the authenticated tenant's namespace and effective delivery permissions", async () => {
    const a = await getJson("/v1/bootstrap", KEY);
    const b = await getJson("/v1/bootstrap", OTHER_KEY);
    expect(a.response.status).toBe(200);
    expect(BootstrapResponseSchema.safeParse(a.body).success).toBe(true);
    expect(a.body.namespaceAccess).toEqual({ allowed: ["workspace"], wildcard: false, default: "workspace" });
    expect(a.body.permissions).toEqual({ deliveryModes: ["hosted-bundle"], hostSourceExport: false });
    expect(a.body.limits).toMatchObject({ requestsPerMinute: 100, uniqueComponentsPerHour: 20, maxSearchResults: 8, maxSelectedComponents: 6 });
    expect(b.body.permissions).toEqual({ deliveryModes: ["hosted-bundle", "specialized-export"], hostSourceExport: true });
    expect(JSON.stringify(a.body)).not.toContain("other-private-namespace");
    for (const secret of [KEY, OTHER_KEY, ADMIN, SIGNING]) expect(JSON.stringify([a.body, b.body])).not.toContain(secret);
    expect(a.response.headers.get("cache-control")).toContain("no-store");
    expect(a.response.headers.get("vary")?.toLowerCase()).toContain("authorization");
    expect(a.body.composerMode).toBe("deterministic");
  });

  it("supports x-api-key and represents wildcard access without listing private namespaces", async () => {
    const response = await fetch(`${base}/v1/bootstrap`, { headers: { "x-api-key": "bootstrap-wildcard-key" } });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.namespaceAccess).toEqual({ allowed: ["*"], wildcard: true, default: "default" });
    expect(body.permissions.hostSourceExport).toBe(false); // Both export flags must be granted.
    expect(JSON.stringify(body)).not.toContain("other-private-namespace");
  });

  it("rate limits authenticated documentation without consuming component exposure", async () => {
    const exposure = vi.spyOn(guard, "recordAndCheckExposure");
    try {
      const described = await getJson("/v1/bootstrap", LIMITED_KEY);
      expect(described.response.status).toBe(200);
      expect(described.body.quickstart.pollIntervalMs).toBe(120_000);
      const limited = await getJson("/openapi.json", LIMITED_KEY);
      expect(limited.response.status).toBe(429);
      expect(limited.body).toMatchObject({ code: "ERR_GW_RATE_LIMITED", ownerModule: "GW" });
      expect(exposure).not.toHaveBeenCalled();
    } finally { exposure.mockRestore(); }
  });

  it("keeps workflow operation IDs and examples aligned with actual Zod request contracts", async () => {
    const { body: spec } = await getJson("/openapi.json", KEY);
    const { body: bootstrap } = await getJson("/v1/bootstrap", KEY);
    const contracts: Record<string, { safeParse(value: unknown): { success: boolean } }> = {
      CapabilitySearchRequest: CapabilitySearchRequestSchema, CreateDesignSessionRequest: CreateDesignSessionRequestSchema,
      GenerateUiRequest: GenerateUiRequestSchema, HostStackSummary: HostStackSummarySchema,
      SessionGenerateRequest: SessionGenerateRequestSchema, SessionPatchRequest: SessionPatchRequestSchema,
    };
    const operations = Object.values(spec.paths).flatMap((methods: any) => Object.values(methods)) as any[];
    for (const step of bootstrap.workflow) expect(operations.some(op => op.operationId === step.operationId)).toBe(true);
    for (const op of operations) {
      const content = op.requestBody?.content?.["application/json"];
      if (!content) continue;
      const name = content.schema.$ref.split("/").at(-1);
      expect(contracts[name]?.safeParse(content.example).success, op.operationId).toBe(true);
      if ("namespace" in content.example) expect(content.example.namespace).toBe("workspace");
    }
    expect(spec.components.schemas.HostStackSummary.properties.dependencies.maxProperties).toBe(400);
    expect(spec.components.schemas.GenerateUiRequest.properties.hostStack.$ref).toBe("#/components/schemas/HostStackSummary");
    const audit = store.listAuditEvents(100).filter(e => e.action === "service.describe");
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain(KEY);
  });

  it("publishes a closed OpenAPI graph for public APIs, with actual async/auth/error contracts", async () => {
    const { response, body: spec } = await getJson("/openapi.json", KEY);
    expect(response.status).toBe(200);
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.servers).toEqual([{ url: "/" }]);
    expect(spec.components.securitySchemes.TenantBearer).toMatchObject({ type: "http", scheme: "bearer" });
    const serialized = JSON.stringify(spec);
    expect(serialized).not.toMatch(/\/admin\/|PrivateComponentVault|sourceFiles|extensionGuide|C:\\\\|VAULT_PROPRIETARY/);
    const operationIds = new Set<string>();
    for (const methods of Object.values(spec.paths) as any[]) for (const operation of Object.values(methods) as any[]) {
      expect(operationIds.has(operation.operationId)).toBe(false);
      operationIds.add(operation.operationId);
    }
    for (const id of ["getBootstrap", "getTaxonomy", "searchCapabilities", "getDesignTokens", "analyzeHostContext", "generateUi",
      "createSession", "getSession", "generateSession", "patchSession", "getJob", "streamJobEvents", "getPreview"]) expect(operationIds.has(id)).toBe(true);
    const walk = (value: any): void => {
      if (!value || typeof value !== "object") return;
      if (value.$ref) {
        expect(value.$ref).toMatch(/^#\/components\/schemas\//);
        expect(value.$ref.slice(2).split("/").reduce((node: any, name: string) => node?.[name], spec)).toBeDefined();
      }
      Object.values(value).forEach(walk);
    };
    walk(spec);
    const gen = spec.paths["/v1/sessions/{sessionId}/generate"].post;
    expect(gen.parameters).toEqual(expect.arrayContaining([expect.objectContaining({ in: "header", name: "Idempotency-Key", required: true })]));
    expect(gen.responses["201"]).toBeDefined();
    expect(gen.responses["202"]).toBeDefined();
    expect(gen.responses["409"]).toBeDefined();
    expect(spec.paths["/v1/jobs/{jobId}/events"].get.responses["200"].content["text/event-stream"]).toBeDefined();
    expect(spec.paths["/v1/previews/{artifactId}"].get.security).toEqual([]);
    expect(spec.components.schemas.SessionPatchRequest.properties.changes.minProperties).toBe(1);
    expect(spec.components.schemas.GenerateUiRequest.properties.componentIds.uniqueItems).toBe(true);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("keeps host headers out of discovery links and generated schema servers", async () => {
    const res = await app.request("/openapi.json", { headers: { ...requestHeaders(), host: "attacker.invalid" } });
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("attacker.invalid");
  });

  it("exposes task skills with permission-aware examples, not a false production readiness claim", async () => {
    const { body: bootstrap } = await getJson("/v1/bootstrap", KEY);
    expect(bootstrap.skills.map((s: any) => s.id)).toEqual(["discover_components", "generate_ui", "edit_ui", "inspect_result", "export_ui"]);
    expect(bootstrap.readiness).toMatchObject({ api: "reachable", generation: "demo_only" });
    expect(bootstrap.quickstart).toMatchObject({ skillId: "generate_ui", stepIds: ["create", "generate", "status", "preview"] });
    const denied = bootstrap.skills.find((s: any) => s.id === "export_ui");
    expect(denied.authorized).toBe(false);
    expect(denied.steps).toEqual([]);
    expect(denied.authorizationReason.length).toBeGreaterThan(0);
    const allowed = (await getJson("/v1/bootstrap", OTHER_KEY)).body.skills.find((s: any) => s.id === "export_ui");
    expect(allowed.authorized).toBe(true);
    expect(allowed.steps.find((s: any) => s.id === "generate").request.body.deliveryMode).toBe("specialized-export");
    for (const skill of bootstrap.skills) {
      expect(skill.title.length).toBeGreaterThan(0);
      expect(skill.whenToUse.length).toBeGreaterThan(0);
      expect(skill.nextAction.length).toBeGreaterThan(0);
      for (const input of skill.inputs) expect(input.name).toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
    }
    expect(JSON.stringify(bootstrap.skills)).not.toMatch(/bootstrap-.*key|\/admin\/|sourceFiles|privateVault/);
    const legacy = structuredClone(bootstrap);
    delete legacy.skills; delete legacy.quickstart; delete legacy.readiness;
    expect(BootstrapResponseSchema.safeParse(legacy).success).toBe(true);
    const modelApp = createUiuxApp({
      store, sessionStore: sessions, retriever: new HybridRetriever(store),
      composer: { mode: "claude", compose: async () => { throw new Error("Must not probe the model when describing skills"); } },
      tenants: [{ tenantId: "readiness-test", apiKey: KEY, namespaces: ["workspace"], allowSpecializedExport: false, maxRequestsPerMinute: 10, maxUniqueComponentsPerHour: 10 }],
      adminKey: ADMIN, signingSecret: SIGNING,
    });
    const modelBootstrap = await (await modelApp.request("/v1/bootstrap", { headers: requestHeaders() })).json();
    expect(modelBootstrap.readiness.generation).toBe("not_checked");
  });

  it("derives skill HTTP locations and schema links from the public OpenAPI contract", async () => {
    const { body: bootstrap } = await getJson("/v1/bootstrap", KEY);
    const { body: spec } = await getJson("/openapi.json", KEY);
    for (const skill of bootstrap.skills) for (const step of skill.steps) {
      expect(spec.paths[step.path]?.[step.method.toLowerCase()]?.operationId).toBe(step.operationId);
      for (const ref of [step.inputSchemaRef, ...step.outputSchemaRefs].filter(Boolean)) {
        expect(ref).toMatch(/^\/openapi\.json#\/components\/schemas\//);
        const name = ref.split("/").at(-1);
        expect(spec.components.schemas[name]).toBeDefined();
      }
      expect(step.request.headers.Authorization).toBeUndefined();
      expect(step.request.headers["x-api-key"]).toBeUndefined();
      if (step.request.body?.namespace) expect(step.request.body.namespace).toBe("workspace");
    }
  });

  it("uses skill examples and returned bindings to generate and edit without loading OpenAPI or SDK", async () => {
    const { body: index } = await getJson("/");
    const { body: bootstrap } = await getJson(index.links.bootstrap, KEY);
    const variables: Record<string, any> = { operationKey: "skill-example-generate" };
    const pointer = (value: any, path: string) => path.slice(1).split("/").reduce((obj, key) => obj?.[key.replaceAll("~1", "/").replaceAll("~0", "~")], value);
    const execute = async (step: any) => {
      const body = step.request.body ? structuredClone(step.request.body) : undefined;
      for (const [path, variable] of Object.entries(step.bindings.body) as [string, string][]) {
        // Examples bind top-level request inputs; values retain number/string types.
        expect(path).toMatch(/^\/[^/]+$/);
        expect(variables[variable]).toBeDefined();
        body[path.slice(1)] = variables[variable];
      }
      const url = step.bindings.url ? new URL(variables[step.bindings.url], base)
        : new URL(step.path.replace(/\{(\w+)\}/g, (_: string, param: string) => {
          const variable = step.bindings.path[param];
          expect(variables[variable]).toBeDefined();
          return encodeURIComponent(variables[variable]);
        }), base);
      expect(url.origin).toBe(base);
      for (const [name, value] of Object.entries(step.request.query ?? {})) url.searchParams.set(name, String(value));
      const headers = { ...step.request.headers };
      if (step.authentication === "tenant-key") headers.Authorization = `Bearer ${KEY}`;
      for (const [name, variable] of Object.entries(step.bindings.headers) as [string, string][]) headers[name] = variables[variable];
      const response = await fetch(url, { method: step.method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12_000) });
      expect(step.successStatuses).toContain(response.status);
      if (step.responseFormat !== "json") return response.text();
      const value = await response.json();
      for (const [name, path] of Object.entries(step.resultBindings) as [string, string][]) {
        const result = pointer(value, path);
        if (result !== undefined) variables[name] = result;
      }
      return value;
    };
    const skill = bootstrap.skills.find((s: any) => s.id === bootstrap.quickstart.skillId);
    for (const id of bootstrap.quickstart.stepIds) {
      const step = skill.steps.find((s: any) => s.id === id);
      let result = await execute(step);
      if (step.completion) {
        for (let i = 0; i < 5 && !step.completion.successValues.includes(pointer(result, step.completion.pointer)); i++) {
          expect(step.completion.failureValues).not.toContain(pointer(result, step.completion.pointer));
          await new Promise(resolve => setTimeout(resolve, bootstrap.quickstart.pollIntervalMs));
          result = await execute(step);
        }
        expect(step.completion.successValues).toContain(pointer(result, step.completion.pointer));
      }
      if (step.responseFormat === "html") expect(result).toContain("data-uiux-node");
    }
    expect(variables.baseRevision).toBe(1);
    expect(variables.nodeId).toBeTruthy();
    const edit = bootstrap.skills.find((s: any) => s.id === "edit_ui");
    variables.operationKey = "skill-example-edit";
    for (const step of edit.steps) await execute(step);
    expect(variables.baseRevision).toBe(2);
  }, 15_000);

  it("discovers routes and runs search -> async generation -> preview -> patch with HTTP only", async () => {
    const index = await getJson("/");
    expect(index.response.status).toBe(200);
    const { body: bootstrap } = await getJson(index.body.links.bootstrap, KEY);
    const { body: spec } = await getJson(bootstrap.links.openapi, KEY);
    const operation = (id: string) => {
      for (const [path, methods] of Object.entries(spec.paths) as [string, any][]) {
        for (const [method, value] of Object.entries(methods) as [string, any][]) if (value.operationId === id) return { path, method, ...value };
      }
      throw new Error(`Undiscoverable operation ${id}`);
    };
    const step = (role: string) => operation(bootstrap.workflow.find((entry: any) => entry.role === role).operationId);
    const invoke = async (op: any, body?: unknown, params: Record<string, string> = {}, extra: Record<string, string> = {}) => {
      const target = new URL(op.path.replace(/\{(\w+)\}/g, (_: string, key: string) => encodeURIComponent(params[key]!)), base);
      expect(target.origin).toBe(base);
      return fetch(target, { method: op.method.toUpperCase(), headers: { ...requestHeaders(), ...extra },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15_000) });
    };
    const namespace = bootstrap.namespaceAccess.default;
    const search = await invoke(step("search"), { namespace, query: "spotlight bento", limit: 1 });
    expect(search.status).toBe(200);
    const cards = (await search.json()).cards;
    expect(cards).toHaveLength(1);
    expect(JSON.stringify(cards)).not.toMatch(/sourceFiles|VAULT_PROPRIETARY|extensionGuide/);
    const created = await invoke(step("create"), { namespace });
    expect(created.status).toBe(201);
    const session = await created.json();
    const generatedBody = { prompt: "Create an Agent workspace with a spotlight feature section", componentIds: [cards[0].contract.id] };
    const generated = await invoke(step("generate"), generatedBody, { sessionId: session.sessionId },
      { "Idempotency-Key": "http-only-generation", Prefer: "respond-async" });
    expect(generated.status).toBe(202);
    const job = await generated.json();
    const stream = await invoke(step("events"), undefined, { jobId: job.jobId });
    expect(stream.status).toBe(200);
    const events = await stream.text();
    expect(events).toContain("event: job.completed");
    const status = await invoke(step("status"), undefined, { jobId: job.jobId });
    const completed = await status.json();
    expect(completed.status).toBe("succeeded");
    expect(completed.result.revision).toBe(1);
    const preview = await fetch(completed.result.generation.previewUrl);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    expect(await preview.text()).toContain("data-uiux-node");
    const replay = await invoke(step("generate"), generatedBody, { sessionId: session.sessionId },
      { "Idempotency-Key": "http-only-generation" });
    expect(replay.status).toBe(201);
    expect((await replay.json()).generation.artifactId).toBe(completed.result.generation.artifactId);
    const nodeId = completed.result.uiIr.nodes[0].nodeId;
    const patch = await invoke(step("patch"), { nodeId, baseRevision: 1, changes: { title: "HTTP-only updated section" } },
      { sessionId: session.sessionId }, { "Idempotency-Key": "http-only-patch" });
    expect(patch.status).toBe(201);
    const patched = await patch.json();
    expect(patched.revision).toBe(2);
    expect(patched.uiIr.nodes[0].title).toBe("HTTP-only updated section");
    const forbidden = await invoke(operation("generateUi"), { namespace, prompt: generatedBody.prompt, deliveryMode: "specialized-export" });
    expect(forbidden.status).toBe(403);
  });
});
