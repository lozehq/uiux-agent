import { DesignTokenDomainSchema } from "@uiux-agent/schema";
import { buildPublicSchemas } from "./openapi-schemas.js";

const schemas = buildPublicSchemas();
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (name: string, description: string) => ({ description, content: { "application/json": { schema: ref(name) } } });
const errors = (...codes: number[]) => Object.fromEntries(codes.map(code => [String(code), json("DiagnosticEnvelope",
  ({ 400: "Invalid request", 401: "Missing/invalid credential or preview ticket", 403: "Namespace or delivery permission denied",
    404: "Resource not found", 409: "Revision or idempotency conflict", 422: "Compatibility, quality or host validation failed",
    429: "Request or component exposure limit exceeded", 500: "Internal failure; inspect traceId and ownerModule",
    502: "Upstream model rejection or protocol failure; inspect the semantic code", 503: "Upstream model unavailable or timeout; inspect retryable" } as Record<number, string>)[code] ?? "Request failed")]));
const id = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", minLength: 1 } });
const body = (name: string, example: unknown) => ({ required: true, content: { "application/json": { schema: ref(name), example } } });
const asyncHeaders = [
  { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1 },
    description: "Create one key per logical operation. Keep the same key and body when retrying; use a new key for changed input." },
  { name: "Prefer", in: "header", required: false, schema: { type: "string", enum: ["respond-async"] },
    description: "Recommended for generation/patch: returns 202 and job URLs without waiting for the model. Omit for synchronous 201." },
];
const mutationResponses = {
  "201": json("SessionGenerationResponse", "Completed revision, UI IR and delivery"),
  "202": json("JobHandle", "Accepted async job; follow statusUrl or eventsUrl"),
  ...errors(400, 401, 403, 404, 409, 422, 429, 500, 502, 503),
};

/** Public HTTP surface only. Relative servers/paths never trust a request Host header. */
export function buildOpenApiDocument(defaultNamespace: string) {
  const namespace = { name: "namespace", in: "query", required: false, schema: { type: "string", default: "default" },
    example: defaultNamespace, description: "Always send bootstrap.namespaceAccess.default or another authorized namespace; the server default is literally 'default'." };
  const generateExample = { prompt: "Create a clear, accessible AI Agent workspace with task history and an interactive composer",
    customizations: { copyLanguage: "en", tone: "clean light workspace" }, deliveryMode: "hosted-bundle" };
  return {
    openapi: "3.1.0",
    info: {
      title: "UIUX Cloud API", version: "1.0.0",
      description: "Connect with the API origin and a tenant API key. Start at /, then authenticated bootstrap. No SDK or model-provider key is required on the client. A client must be able to issue HTTP requests. Public discovery never returns mother-component source.",
    },
    servers: [{ url: "/" }],
    security: [{ TenantBearer: [] }, { TenantApiKey: [] }],
    paths: {
      "/": { get: { operationId: "getServiceIndex", summary: "Find authentication and API discovery links", security: [],
        responses: { "200": json("ServiceIndex", "Public connection entry") } } },
      "/health": { get: { operationId: "getHealth", summary: "Check service health", security: [], responses: {
        "200": { description: "Health only, not proof of model-provider availability",
          content: { "application/json": { schema: { type: "object", required: ["status", "service", "composerMode"],
            properties: { status: { const: "ok" }, service: { const: "uiux-agent-cloud" }, composerMode: { enum: ["claude", "deterministic"] } } } } } },
      } } },
      "/v1/bootstrap": { get: { operationId: "getBootstrap", summary: "Discover this key's permissions, limits and production workflow",
        responses: { "200": json("BootstrapResponse", "Tenant-specific connection contract"), ...errors(401, 429, 500) } } },
      "/openapi.json": { get: { operationId: "getOpenApi", summary: "Read machine-readable public HTTP contracts",
        responses: { "200": { description: "This OpenAPI 3.1 document", content: { "application/json": { schema: { type: "object" } } } }, ...errors(401, 429, 500) } } },
      "/v1/taxonomy": { get: { operationId: "getTaxonomy", summary: "Read the namespace capability map, not a bulk source catalog",
        parameters: [namespace], responses: { "200": json("TaxonomyResponse", "Capability categories and token domains"), ...errors(401, 403, 429, 500) } } },
      "/v1/capabilities/search": { post: { operationId: "searchCapabilities", summary: "Search sanitized capabilities by concrete intent",
        requestBody: body("CapabilitySearchRequest", { namespace: defaultNamespace, query: "Agent chat task history", limit: 5, maxTokens: 2500 }),
        description: "Use returned cards[].contract.id as componentIds. Bulk enumeration is forbidden. Retrieval and generation share the unique-component exposure limit.",
        responses: { "200": json("CapabilitySearchResponse", "Public capability cards, no source"), ...errors(400, 401, 403, 429, 500) } } },
      "/v1/tokens": { get: { operationId: "getDesignTokens", summary: "Read semantic design tokens",
        parameters: [namespace, { name: "domain", in: "query", required: false, schema: { type: "string", enum: DesignTokenDomainSchema.options } }],
        responses: { "200": { description: "Full token system, or the selected domain when domain is supplied",
          content: { "application/json": { schema: { oneOf: [ref("DesignTokenSystem"), ref("DomainTokensResponse")] } } } }, ...errors(400, 401, 403, 404, 429, 500) } } },
      "/v1/contexts/analyze": { post: { operationId: "analyzeHostContext", summary: "Analyze a source-free host package summary",
        requestBody: body("HostStackSummary", { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0" } }),
        description: "Send package names/version ranges, not source files, lockfiles or secrets. Reuse the same summary as hostStack in generation; a normalized profile is not a replacement for that input.",
        responses: { "200": json("HostContextAnalyzeResponse", "Normalized host profile"), ...errors(400, 401, 422, 429, 500) } } },
      "/v1/generate": { post: { operationId: "generateUi", summary: "Generate a one-shot preview or authorized export",
        requestBody: body("GenerateUiRequest", { namespace: defaultNamespace, ...generateExample }),
        description: "Synchronous only. For long model calls and later edits prefer sessions with respond-async. componentIds are optional; omitting them invokes platform selection. Export permissions remain enforced server-side.",
        responses: { "201": json("GenerateUiResponse", "Signed preview and optional authorized export"), ...errors(400, 401, 403, 422, 429, 500, 502, 503) } } },
      "/v1/sessions": { post: { operationId: "createSession", summary: "Create a design session for generation and revisions",
        requestBody: body("CreateDesignSessionRequest", { namespace: defaultNamespace }),
        responses: { "201": json("DesignSession", "New session at revision 0"), ...errors(400, 401, 403, 429, 500) } } },
      "/v1/sessions/{sessionId}": { get: { operationId: "getSession", summary: "Read current revision, nodes and preview",
        parameters: [id("sessionId")], responses: { "200": json("DesignSession", "Current tenant-owned session"), ...errors(401, 403, 404, 429, 500) } } },
      "/v1/sessions/{sessionId}/generate": { post: { operationId: "generateSession", summary: "Generate the initial session revision",
        parameters: [id("sessionId"), ...asyncHeaders], requestBody: body("SessionGenerateRequest", generateExample),
        description: "Use the namespace already chosen at session creation. Prefer respond-async. An idempotency key is required in both modes.",
        responses: mutationResponses } },
      "/v1/sessions/{sessionId}/patch": { post: { operationId: "patchSession", summary: "Modify one UI IR node while preserving other nodes",
        parameters: [id("sessionId"), ...asyncHeaders],
        requestBody: body("SessionPatchRequest", { nodeId: "<nodeId from current uiIr.nodes>", baseRevision: 1, changes: { title: "Updated task summary" } }),
        description: "Read the current session, select an existing nodeId and pass its current revision. On revision conflict, refresh state before deciding a new operation; do not blindly replay stale edits.",
        responses: mutationResponses } },
      "/v1/jobs/{jobId}": { get: { operationId: "getJob", summary: "Poll async status and completed result or structured failure",
        parameters: [id("jobId")], responses: { "200": json("JobStatusResponse", "queued/running/succeeded/failed. Only result indicates completed generation."),
          ...errors(401, 404, 429, 500) } } },
      "/v1/jobs/{jobId}/events": { get: { operationId: "streamJobEvents", summary: "Subscribe to stage progress and terminal outcome",
        parameters: [id("jobId"), { name: "Last-Event-ID", in: "header", required: false, schema: { type: "string", pattern: "^\\d+$" } }],
        description: "Authenticated fetch stream, not browser EventSource without headers. SSE id is a numeric string; event is stage.progress, preview.ready, job.completed or job.failed; data is the corresponding JobEvent.data JSON. Reconnect with Last-Event-ID. Only a terminal event finishes the operation. Poll getJob when streaming is unavailable. Jobs are process-local and may disappear after restart/expiry.",
        responses: { "200": { description: "SSE stream; JobEvent documents each decoded event",
          content: { "text/event-stream": { schema: { type: "string" }, example: "id: 1\nevent: stage.progress\ndata: {\"jobId\":\"example\",\"stage\":\"understand\",\"percent\":10,\"traceId\":\"example\"}\n\n" } } },
          ...errors(400, 401, 404, 429, 500) } } },
      "/v1/previews/{artifactId}": { get: { operationId: "getPreview", summary: "Open the exact signed previewUrl returned by generation", security: [],
        parameters: [id("artifactId"), { name: "ticket", in: "query", required: true, schema: { type: "string", minLength: 1 } }],
        description: "Use the returned URL without changing its artifactId or ticket. Do not log/share tickets or attach API keys to third-party URLs. The preview is sandboxed read-only UI, not a live business backend.",
        responses: { "200": { description: "Self-contained sandboxed HTML", content: { "text/html": { schema: { type: "string" } } } }, ...errors(401, 404, 500) } } },
    },
    components: {
      securitySchemes: {
        TenantBearer: { type: "http", scheme: "bearer", description: "Tenant API key, not an admin or model-provider credential." },
        TenantApiKey: { type: "apiKey", in: "header", name: "x-api-key", description: "Alternative to Authorization: Bearer. Never put keys in URLs." },
      },
      schemas,
    },
  };
}
