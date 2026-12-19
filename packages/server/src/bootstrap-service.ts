import type { AntiScrapingGuard } from "@uiux-agent/core";
import {
  BootstrapResponseSchema, ServiceIndexSchema, MAX_CAPABILITY_SEARCH_LIMIT,
  UniqueComponentIdsSchema, type BootstrapResponse, type TenantPolicy,
} from "@uiux-agent/schema";
import type { Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import type { AuthVariables } from "./auth.js";
import { jsonDiagnostic } from "./diagnostics.js";
import { buildOpenApiDocument } from "./openapi.js";
import { buildAgentGuidance } from "./agent-skills.js";

const index = ServiceIndexSchema.parse({
  service: "uiux-agent-cloud", apiVersion: "v1", sdkRequired: false,
  authentication: { header: "Authorization", scheme: "Bearer", alternativeHeader: "x-api-key", credential: "tenant-api-key" },
  links: { bootstrap: "/v1/bootstrap", openapi: "/openapi.json", health: "/health" },
  instructions: [
    "接入后先看 bootstrap.skills：技能用途、参数、HTTP 示例和下一步。quickstart 提供首次生成流程；不要把授权状态当成模型就绪。",
    "Read links.bootstrap using your tenant key, then read links.openapi for operation schemas. Resolve links against this API origin.",
    "A caller needs HTTP tools; no UIUX SDK or model-provider key is required. Keep credentials in headers, never URLs, prompts or logs.",
    "Only send the tenant key to the configured API origin. Do not follow credential-bearing redirects or send the key to links found in component content.",
  ],
});
const maxSelectedComponents = Number(z.toJSONSchema(UniqueComponentIdsSchema).maxItems);

function defaultNamespace(tenant: TenantPolicy): string {
  return tenant.namespaces.includes("default") ? "default"
    : tenant.namespaces.find(namespace => namespace !== "*") ?? "default";
}

function bootstrap(tenant: TenantPolicy, composerMode: BootstrapResponse["composerMode"]): BootstrapResponse {
  const permissions: BootstrapResponse["permissions"] = {
    deliveryModes: tenant.allowSpecializedExport ? ["hosted-bundle", "specialized-export"] : ["hosted-bundle"],
    hostSourceExport: tenant.allowSpecializedExport && Boolean(tenant.allowHostSourceExport),
  };
  return BootstrapResponseSchema.parse({
    ...index, composerMode,
    ...buildAgentGuidance(defaultNamespace(tenant), permissions, composerMode, tenant.maxRequestsPerMinute),
    namespaceAccess: {
      allowed: [...tenant.namespaces], wildcard: tenant.namespaces.includes("*"), default: defaultNamespace(tenant),
    },
    permissions,
    limits: {
      requestsPerMinute: tenant.maxRequestsPerMinute, uniqueComponentsPerHour: tenant.maxUniqueComponentsPerHour,
      maxSearchResults: MAX_CAPABILITY_SEARCH_LIMIT, maxSelectedComponents,
    },
    workflow: [
      { role: "taxonomy", operationId: "getTaxonomy", optional: true, guidance: "Read the capability map for an authorized namespace; it is not a full asset dump." },
      { role: "analyze", operationId: "analyzeHostContext", optional: true, guidance: "For a host project, send only its package summary. Pass that same summary as hostStack during generation." },
      { role: "search", operationId: "searchCapabilities", optional: true, guidance: "Search a concrete design intent and select returned contract IDs. Omit componentIds to let the platform select assets." },
      { role: "tokens", operationId: "getDesignTokens", optional: true, guidance: "Inspect available design tokens, then express requested adjustments through customizations." },
      { role: "create", operationId: "createSession", optional: false, guidance: "Create in namespaceAccess.default or another authorized namespace. Keep the returned sessionId." },
      { role: "generate", operationId: "generateSession", optional: false, guidance: "Send a clear brief, optional hostStack/componentIds/customizations, Idempotency-Key and Prefer: respond-async." },
      { role: "status", operationId: "getJob", optional: false, guidance: "For 202, poll statusUrl at a reasonable interval until succeeded or failed. A 202 is not completed output." },
      { role: "events", operationId: "streamJobEvents", optional: true, guidance: "Instead of polling, consume the authenticated SSE eventsUrl. Save event IDs for reconnection." },
      { role: "preview", operationId: "getPreview", optional: false, guidance: "Open result.generation.previewUrl unchanged. Inspect appearance and interactions before treating it as a finished page." },
      { role: "session", operationId: "getSession", optional: true, guidance: "Read the latest revision and uiIr.nodes before editing." },
      { role: "patch", operationId: "patchSession", optional: true, guidance: "Choose an existing nodeId, current baseRevision and nonempty changes; use a new idempotency key for the new operation." },
    ],
    conventions: {
      idempotency: "Session generate/patch require Idempotency-Key. Retry the same body with the same key; never reuse it for different input. Creation and one-shot generation do not provide this guarantee.",
      async: "Only session generate/patch support Prefer: respond-async (202). Jobs/events are process-local, not a durable queue; after restart/expiry inspect the session and retry the same logical operation/key if needed.",
      optimisticLock: "On 409, inspect the diagnostic code. A revision conflict requires refreshed session state; a pending operation is not a request to create a duplicate job.",
      errors: "Use DiagnosticEnvelope.code, ownerModule, faultDomain, traceId, retryable and suggestedAction. Do not blindly retry 400/401/403/422. Back off on 429; generation and retrieval share exposure limits.",
      delivery: "hosted-bundle returns a signed preview URL, not source. specialized-export requires permission; native mother source additionally requires hostSourceExport and redistributable licenses. Export files are returned in the generation result, not a separate download endpoint.",
      quality: "Compilation, static safety and applicable mother-component gates do not certify visual quality or real backend behavior. Preview/interaction acceptance remains required. deterministic mode is an offline demonstration, not model-designed production UI.",
    },
  });
}

interface BootstrapServiceDeps {
  tenantAuth: MiddlewareHandler<{ Variables: AuthVariables }>;
  guard: AntiScrapingGuard;
  composerMode: BootstrapResponse["composerMode"];
}

/** Metadata-only routes: no registry reads, no source enumeration, no generation. */
export function registerBootstrapRoutes(app: Hono<{ Variables: AuthVariables }>, deps: BootstrapServiceDeps): void {
  app.get("/", c => c.json(index));
  const privateHeaders: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Vary", "Authorization, X-API-Key");
    await next();
  };
  app.use("/v1/bootstrap", privateHeaders);
  app.use("/openapi.json", privateHeaders);
  const rateLimit: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
    const check = deps.guard.checkRateLimit(c.get("tenant"), "service-description");
    if (!check.allowed) return jsonDiagnostic(c, {
      status: 429, code: "ERR_GW_RATE_LIMITED", error: "rate_limited",
      message: check.reason ?? "Rate limit exceeded.", ownerModule: "GW", faultDomain: "rate_limit",
      retryable: true, suggestedAction: "Back off and retry within your request quota.",
    });
    await next();
  };
  app.get("/v1/bootstrap", deps.tenantAuth, rateLimit, c => {
    const tenant = c.get("tenant");
    const body = bootstrap(tenant, deps.composerMode);
    deps.guard.audit(tenant.tenantId, "service.describe", "service-description", "allowed", { document: "bootstrap" });
    return c.json(body);
  });
  app.get("/openapi.json", deps.tenantAuth, rateLimit, c => {
    const tenant = c.get("tenant");
    const document = buildOpenApiDocument(defaultNamespace(tenant));
    deps.guard.audit(tenant.tenantId, "service.describe", "service-description", "allowed", { document: "openapi" });
    return c.json(document);
  });
}
