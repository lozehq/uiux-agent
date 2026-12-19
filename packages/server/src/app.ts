import {
  GenerationTraceStore,
  HOSTED_PREVIEW_CSP,
  PreviewArtifactStore,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import {
  AntiScrapingGuard,
  DiscoveryError,
  DiscoveryService,
  HybridRetriever,
  InMemoryJobStore,
  PreviewTicketSigner,
  type RegistryStore,
  SqliteDesignSessionStore,
  type DesignSessionStore,
} from "@uiux-agent/core";
import {
  CapabilitySearchRequestSchema,
  GenerateUiRequestSchema,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { type Context, Hono } from "hono";
import {
  type AuthVariables,
  createAdminAuthMiddleware,
  createTenantAuthMiddleware,
} from "./auth.js";
import { jsonDiagnostic, reportInternalError, traceIdMiddleware } from "./diagnostics.js";
import { generateUiForTenant, type GenerationServiceDeps } from "./generation-service.js";
import { registerHostContextRoutes } from "./host-context-route.js";
import { registerSessionRoutes } from "./session-service.js";
import { registerBootstrapRoutes } from "./bootstrap-service.js";

export interface UiuxServerDeps {
  store: RegistryStore;
  retriever: HybridRetriever;
  composer: UiComposerEngine;
  tenants: TenantPolicy[];
  adminKey: string;
  signingSecret: string;
  publicBaseUrl?: string;
  previewTtlMs?: number;
  artifactStore?: PreviewArtifactStore;
  sessionStore?: DesignSessionStore;
  guard?: AntiScrapingGuard;
  /**
   * Internal generation decision traces (admin plane only). Defaults to an
   * in-memory store; pass `false` to turn tracing off.
   */
  traceStore?: GenerationTraceStore | false;
  /** Async session jobs and their SSE event logs (`/v1/jobs/*`). Defaults to in-memory. */
  jobStore?: InMemoryJobStore;
  /** SSE keep-alive interval for `/v1/jobs/:jobId/events`. Default 15 s. */
  jobHeartbeatMs?: number;
}

function discoveryDiagnostic(c: Context, error: DiscoveryError): Response {
  return jsonDiagnostic(c, {
    status: error.details.httpStatus,
    code: error.details.code,
    error: error.details.error,
    message: error.details.message,
    ownerModule: "DISC",
    faultDomain: "discovery",
    retryable: false,
    targetRef: error.details.targetRef,
    suggestedAction: error.details.suggestedAction,
  });
}

/**
 * Creates the Hono Cloud API Gateway (Layer 2) enforcing Dual-Plane Anti-Leak Isolation:
 * - Plane A (`/v1/taxonomy`, `/v1/capabilities/search`, `/v1/tokens`):
 *   strictly sanitized contracts, zero raw source code, anti-scraping guard.
 * - Plane B (`/v1/generate`, `/v1/previews/:artifactId`):
 *   cloud-side vault synthesis + esbuild Level-1 hosted bundle with signed ticket.
 * - Admin Plane (`/admin/*`): isolated by separate `x-admin-key`; read-only
 *   traces and audit. Asset ingestion runs offline only (`pnpm ingest:*`).
 *
 * Routes only authenticate, guard and wrap diagnostics; registry reads go
 * through the Layer 3 DISC service, never straight to the store.
 */
export function createUiuxApp(deps: UiuxServerDeps): Hono<{ Variables: AuthVariables }> {
  const app = new Hono<{ Variables: AuthVariables }>();
  app.use("*", traceIdMiddleware);
  const guard = deps.guard ?? new AntiScrapingGuard(deps.store);
  const signer = new PreviewTicketSigner(deps.signingSecret);
  const previewTtlMs = deps.previewTtlMs ?? 30 * 60 * 1000;
  const artifacts =
    deps.artifactStore ?? new PreviewArtifactStore({ defaultTtlMs: previewTtlMs });
  const sessionStore = deps.sessionStore ?? new SqliteDesignSessionStore(":memory:");
  const traces = deps.traceStore === false ? undefined : deps.traceStore ?? new GenerationTraceStore();
  const discovery = new DiscoveryService(deps.store, deps.retriever);
  const generationDeps: GenerationServiceDeps = {
    store: deps.store,
    retriever: deps.retriever,
    discovery,
    composer: deps.composer,
    guard,
    signer,
    artifacts,
    publicBaseUrl: deps.publicBaseUrl,
    previewTtlMs,
    ...(traces ? { traces } : {}),
  };

  const tenantAuth = createTenantAuthMiddleware(deps.tenants);
  const adminAuth = createAdminAuthMiddleware(deps.adminKey);
  registerBootstrapRoutes(app, { tenantAuth, guard, composerMode: deps.composer.mode });

  // Public health endpoint (no sensitive registry details)
  app.get("/health", (c) =>
    c.json({
      status: "ok",
      service: "uiux-agent-cloud",
      composerMode: deps.composer.mode,
    }),
  );

  // =========================================================================
  // PLANE A: Client Capability Discovery (ZERO source code ever returned)
  // =========================================================================

  app.get("/v1/taxonomy", tenantAuth, (c) => {
    const tenant = c.get("tenant");
    const namespace = c.req.query("namespace") ?? "default";

    const nsCheck = guard.checkNamespace(tenant, namespace);
    if (!nsCheck.allowed) {
      return jsonDiagnostic(c, {
        status: nsCheck.statusCode ?? 403,
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        error: "forbidden",
        message: nsCheck.reason ?? "Namespace access is forbidden.",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
        retryable: false,
        targetRef: { namespace },
        suggestedAction: "Use an authorized namespace or request tenant access.",
      });
    }

    const rateCheck = guard.checkRateLimit(tenant, namespace);
    if (!rateCheck.allowed) {
      return jsonDiagnostic(c, {
        status: rateCheck.statusCode ?? 429,
        code: "ERR_GW_RATE_LIMITED",
        error: "rate_limited",
        message: rateCheck.reason ?? "Rate limit exceeded.",
        ownerModule: "GW",
        faultDomain: "rate_limit",
        retryable: true,
        targetRef: { namespace },
        suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
      });
    }

    const taxonomy = discovery.getTaxonomy(namespace);
    guard.audit(tenant.tenantId, "taxonomy.read", namespace, "allowed", {
      totalCapabilities: taxonomy.totalCapabilities,
    });
    return c.json(taxonomy);
  });

  app.post("/v1/capabilities/search", tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return jsonDiagnostic(c, {
        status: 400,
        code: "ERR_GW_INVALID_JSON",
        error: "invalid_json",
        message: "Request body must be valid JSON.",
        ownerModule: "GW",
        faultDomain: "request_validation",
        retryable: false,
        suggestedAction: "Send a valid JSON object with the required request fields.",
      });
    }

    const parsed = CapabilitySearchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonDiagnostic(c, {
        status: 400,
        code: "ERR_GW_VALIDATION",
        error: "validation_error",
        message: "Request parameters failed validation.",
        ownerModule: "GW",
        faultDomain: "request_validation",
        retryable: false,
        issues: parsed.error.issues,
        suggestedAction: "Fix the reported request fields and retry.",
      });
    }

    const req = parsed.data;
    const namespace = req.namespace;
    const nsCheck = guard.checkNamespace(tenant, req.namespace);
    if (!nsCheck.allowed) {
      return jsonDiagnostic(c, {
        status: nsCheck.statusCode ?? 403,
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        error: "forbidden",
        message: nsCheck.reason ?? "Namespace access is forbidden.",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
        retryable: false,
        targetRef: { namespace },
        suggestedAction: "Use an authorized namespace or request tenant access.",
      });
    }

    const rateCheck = guard.checkRateLimit(tenant, req.namespace);
    if (!rateCheck.allowed) {
      return jsonDiagnostic(c, {
        status: rateCheck.statusCode ?? 429,
        code: "ERR_GW_RATE_LIMITED",
        error: "rate_limited",
        message: rateCheck.reason ?? "Rate limit exceeded.",
        ownerModule: "GW",
        faultDomain: "rate_limit",
        retryable: true,
        targetRef: { namespace },
        suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
      });
    }

    const intentCheck = guard.checkSearchIntent(tenant, req.namespace, req.query);
    if (!intentCheck.allowed) {
      return jsonDiagnostic(c, {
        status: intentCheck.statusCode ?? 400,
        code: "ERR_GW_SCRAPING_BLOCKED",
        error: "scraping_blocked",
        message: intentCheck.reason ?? "Bulk catalog enumeration is prohibited.",
        ownerModule: "GW",
        faultDomain: "anti_scraping",
        retryable: false,
        targetRef: { namespace: req.namespace, field: "query" },
        suggestedAction: "Provide a specific UI/UX intent instead of a wildcard query.",
      });
    }

    const result = await discovery.searchCapabilities(req);

    // Track unique capability IDs exposed to this tenant to block systematic harvesting
    const exposureCheck = guard.recordAndCheckExposure(
      tenant,
      req.namespace,
      result.cards.map((card) => card.contract.id),
    );
    if (!exposureCheck.allowed) {
      return jsonDiagnostic(c, {
        status: exposureCheck.statusCode ?? 429,
        code: "ERR_GW_EXPOSURE_CAP",
        error: "enumeration_blocked",
        message: exposureCheck.reason ?? "Unique capability exposure limit exceeded.",
        ownerModule: "GW",
        faultDomain: "anti_scraping",
        retryable: false,
        targetRef: { namespace: req.namespace },
        suggestedAction: "Reuse already exposed capabilities or request a higher exposure quota.",
      });
    }

    guard.audit(tenant.tenantId, "capabilities.search", req.namespace, "allowed", {
      queryLength: req.query.length,
      returnedCount: result.cards.length,
      estimatedTokens: result.estimatedTokens,
    });

    return c.json(result);
  });

  app.get("/v1/tokens", tenantAuth, (c) => {
    const tenant = c.get("tenant");
    const namespace = c.req.query("namespace") ?? "default";
    const domainParam = c.req.query("domain");

    const nsCheck = guard.checkNamespace(tenant, namespace);
    if (!nsCheck.allowed) {
      return jsonDiagnostic(c, {
        status: nsCheck.statusCode ?? 403,
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        error: "forbidden",
        message: nsCheck.reason ?? "Namespace access is forbidden.",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
        retryable: false,
        targetRef: { namespace },
        suggestedAction: "Use an authorized namespace or request tenant access.",
      });
    }

    const rateCheck = guard.checkRateLimit(tenant, namespace);
    if (!rateCheck.allowed) {
      return jsonDiagnostic(c, {
        status: rateCheck.statusCode ?? 429,
        code: "ERR_GW_RATE_LIMITED",
        error: "rate_limited",
        message: rateCheck.reason ?? "Rate limit exceeded.",
        ownerModule: "GW",
        faultDomain: "rate_limit",
        retryable: true,
        targetRef: { namespace },
        suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
      });
    }

    let tokens: ReturnType<DiscoveryService["getTokens"]>;
    try {
      tokens = discovery.getTokens(namespace, domainParam || undefined);
    } catch (error) {
      if (error instanceof DiscoveryError) return discoveryDiagnostic(c, error);
      throw error;
    }

    guard.audit(tenant.tenantId, "tokens.read", namespace, "allowed", {
      domain: "domain" in tokens ? tokens.domain : "all",
    });
    return c.json(tokens);
  });

  // Host stack analysis (DISC): a sanitized package summary in, a profile out; no registry reads.
  registerHostContextRoutes(app, { tenantAuth, guard });

  // =========================================================================
  // PLANE B: Cloud UI Synthesis & Signed Level-1 Preview Delivery
  // =========================================================================

  app.post("/v1/generate", tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return jsonDiagnostic(c, {
        status: 400,
        code: "ERR_GW_INVALID_JSON",
        error: "invalid_json",
        message: "Request body must be valid JSON.",
        ownerModule: "GW",
        faultDomain: "request_validation",
        retryable: false,
        suggestedAction: "Send a valid JSON object with the required request fields.",
      });
    }

    const parsed = GenerateUiRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonDiagnostic(c, {
        status: 400,
        code: "ERR_GW_VALIDATION",
        error: "validation_error",
        message: "Request parameters failed validation.",
        ownerModule: "GW",
        faultDomain: "request_validation",
        retryable: false,
        issues: parsed.error.issues,
        suggestedAction: "Fix the reported request fields and retry.",
      });
    }

    const result = await generateUiForTenant(c, tenant, parsed.data, generationDeps);
    if (result instanceof Response) return result;
    return c.json(result.response, 201);
  });

  registerSessionRoutes(app, {
    sessions: sessionStore,
    generation: generationDeps,
    tenantAuth,
    jobs: {
      jobs: deps.jobStore ?? new InMemoryJobStore(),
      ...(deps.publicBaseUrl ? { publicBaseUrl: deps.publicBaseUrl } : {}),
      ...(deps.jobHeartbeatMs ? { heartbeatMs: deps.jobHeartbeatMs } : {}),
    },
  });

  app.get("/v1/previews/:artifactId", (c) => {
    const artifactId = c.req.param("artifactId");
    const ticket = c.req.query("ticket");
    if (!ticket) {
      return jsonDiagnostic(c, {
        status: 401,
        code: "ERR_PREV_TICKET_MISSING",
        error: "unauthorized",
        message: "Signed preview ticket is required.",
        ownerModule: "PREV",
        faultDomain: "preview_auth",
        retryable: false,
        targetRef: { artifactId },
        suggestedAction: "Request a new preview URL with a valid signed ticket.",
      });
    }

    const verified = signer.verify(ticket, artifactId);
    if (!verified) {
      return jsonDiagnostic(c, {
        status: 401,
        code: "ERR_PREV_TICKET_INVALID",
        error: "unauthorized",
        message: "Preview ticket is invalid or expired.",
        ownerModule: "PREV",
        faultDomain: "preview_auth",
        retryable: false,
        targetRef: { artifactId },
        suggestedAction: "Request a fresh signed preview ticket before retrying.",
      });
    }

    const artifact = artifacts.get(artifactId, verified.tenantId);
    if (!artifact) {
      return jsonDiagnostic(c, {
        status: 404,
        code: "ERR_PREV_NOT_FOUND",
        error: "not_found",
        message: "Preview artifact has expired or does not exist.",
        ownerModule: "PREV",
        faultDomain: "preview_delivery",
        retryable: false,
        targetRef: { artifactId },
        suggestedAction: "Generate a new preview artifact and use its unexpired URL.",
      });
    }

    guard.audit(verified.tenantId, "preview.view", artifact.namespace, "allowed", {
      artifactId,
    });

    return c.html(artifact.html, 200, {
      "Content-Security-Policy": HOSTED_PREVIEW_CSP,
      "Cache-Control": "no-store, private, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "no-referrer",
    });
  });

  // =========================================================================
  // ADMIN PLANE: Read-only Trace & Security Audit Inspection
  // (asset ingestion is offline only: `pnpm ingest:*`)
  // =========================================================================

  // Generation decision traces: which components were searched, picked and
  // rejected and why, their source libraries, design choices and every
  // synthesis step. Component names and sources only; never private source.
  const traceDisabled = (c: Parameters<typeof jsonDiagnostic>[0]) =>
    jsonDiagnostic(c, {
      status: 404,
      code: "ERR_TRACE_DISABLED",
      error: "not_found",
      message: "Generation tracing is turned off on this gateway.",
      ownerModule: "GW",
      faultDomain: "routing",
      retryable: false,
      suggestedAction: "Start the gateway with a trace store to record generation decision traces.",
    });
  const traceNotFound = (c: Parameters<typeof jsonDiagnostic>[0], ref: { artifactId?: string; path?: string }) =>
    jsonDiagnostic(c, {
      status: 404,
      code: "ERR_TRACE_NOT_FOUND",
      error: "not_found",
      message: "No generation trace matches this id.",
      ownerModule: "GW",
      faultDomain: "routing",
      retryable: false,
      targetRef: ref,
      suggestedAction: "List recent traces with GET /admin/traces and use one of their ids.",
    });

  app.get("/admin/traces", adminAuth, (c) => {
    if (!traces) return traceDisabled(c);
    const limitRaw = Number(c.req.query("limit") ?? "50");
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 50;
    const status = c.req.query("status");
    return c.json({
      traces: traces.list({
        limit,
        ...(c.req.query("tenantId") ? { tenantId: c.req.query("tenantId")! } : {}),
        ...(c.req.query("namespace") ? { namespace: c.req.query("namespace")! } : {}),
        ...(status === "succeeded" || status === "failed" || status === "running" ? { status } : {}),
      }),
    });
  });

  app.get("/admin/traces/:traceId", adminAuth, (c) => {
    if (!traces) return traceDisabled(c);
    const traceId = c.req.param("traceId");
    const trace = traces.get(traceId);
    return trace ? c.json(trace) : traceNotFound(c, { path: c.req.path });
  });

  app.get("/admin/artifacts/:artifactId/trace", adminAuth, (c) => {
    if (!traces) return traceDisabled(c);
    const artifactId = c.req.param("artifactId");
    const trace = traces.getByArtifact(artifactId);
    return trace ? c.json(trace) : traceNotFound(c, { artifactId });
  });

  app.get("/admin/audit", adminAuth, (c) => {
    const limitRaw = Number(c.req.query("limit") ?? "50");
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(500, Math.floor(limitRaw)))
      : 50;
    return c.json({ events: guard.listAuditEvents(limit) });
  });

  app.notFound((c) =>
    jsonDiagnostic(c, {
      status: 404,
      code: "ERR_GW_NOT_FOUND",
      error: "not_found",
      message: `No route matches ${c.req.path}.`,
      ownerModule: "GW",
      faultDomain: "routing",
      retryable: false,
      targetRef: { path: c.req.path },
      suggestedAction: "Check the /v1 route and HTTP method.",
    }),
  );

  app.onError((error, c) => {
    reportInternalError(c, "GW", error);
    return jsonDiagnostic(c, {
      status: 500,
      code: "ERR_GW_INTERNAL",
      error: "internal_error",
      message: "An unexpected gateway error occurred. Retry the request or contact the platform operator.",
      ownerModule: "GW",
      faultDomain: "internal",
      retryable: true,
      suggestedAction: "Retry with the same trace ID or inspect the gateway error logs.",
    });
  });

  return app;
}
