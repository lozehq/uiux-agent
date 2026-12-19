import { type AntiScrapingGuard, HOST_PACKAGE_ALLOWLIST, resolveHostStackProfile } from "@uiux-agent/core";
import { type HostContextAnalyzeResponse, HostStackSummarySchema } from "@uiux-agent/schema";
import type { Hono, MiddlewareHandler } from "hono";
import type { AuthVariables } from "./auth.js";
import { jsonDiagnostic } from "./diagnostics.js";

interface HostContextRouteDeps {
  tenantAuth: MiddlewareHandler<{ Variables: AuthVariables }>;
  guard: AntiScrapingGuard;
}

/** Rate-limit and audit label: analysis reads no namespace and touches no component. */
const HOST_CONTEXT_SCOPE = "host-context";

/**
 * DISC `POST /v1/contexts/analyze`: turn a sanitized host summary (package
 * names, version ranges, optional overrides) into the HostStackProfile the
 * cloud would plan and synthesize against. Read-only, tenant-authenticated and
 * rate-limited; it never reads the registry, so it does not count toward the
 * component exposure ceiling. Rules live in `core`, not here.
 */
export function registerHostContextRoutes(app: Hono<{ Variables: AuthVariables }>, deps: HostContextRouteDeps): void {
  app.post("/v1/contexts/analyze", deps.tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    const rateCheck = deps.guard.checkRateLimit(tenant, HOST_CONTEXT_SCOPE);
    if (!rateCheck.allowed) {
      return jsonDiagnostic(c, {
        status: rateCheck.statusCode ?? 429,
        code: "ERR_GW_RATE_LIMITED",
        error: "rate_limited",
        message: rateCheck.reason ?? "Rate limit exceeded.",
        ownerModule: "GW",
        faultDomain: "rate_limit",
        retryable: true,
        suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
      });
    }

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
        suggestedAction: "Send the host summary as a JSON object.",
      });
    }

    const parsed = HostStackSummarySchema.safeParse(rawBody);
    const profile = parsed.success ? resolveHostStackProfile(parsed.data) : undefined;
    if (!parsed.success || !profile) {
      return jsonDiagnostic(c, {
        status: 422,
        code: "ERR_DISC_HOST_PARSE",
        error: "host_context_invalid",
        message: parsed.success
          ? "The host summary names no dependencies and no framework, so no stack can be derived."
          : "The host summary failed validation.",
        ownerModule: "DISC",
        faultDomain: "discovery",
        retryable: false,
        ...(parsed.success ? {} : { issues: parsed.error.issues }),
        suggestedAction:
          "Send { dependencies: { name: versionRange } } from the host package.json (at most 400), or set framework explicitly.",
      });
    }

    const dependencyNames = Object.keys(parsed.data.dependencies ?? {});
    const allowed = new Set(HOST_PACKAGE_ALLOWLIST);
    const body: HostContextAnalyzeResponse = {
      profile,
      ignoredDependencyCount: dependencyNames.filter((name) => !allowed.has(name)).length,
    };
    return c.json(body);
  });
}
