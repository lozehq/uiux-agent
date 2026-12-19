import { timingSafeEqual } from "node:crypto";
import type { TenantPolicy } from "@uiux-agent/schema";
import type { Context, MiddlewareHandler } from "hono";
import { jsonDiagnostic } from "./diagnostics.js";

export interface AuthVariables {
  tenant: TenantPolicy;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function extractApiKey(c: Context): string | null {
  const headerKey = c.req.header("x-api-key");
  if (headerKey) return headerKey.trim();

  const auth = c.req.header("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

export function createTenantAuthMiddleware(
  tenants: TenantPolicy[],
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    const provided = extractApiKey(c);
    if (!provided) {
      return jsonDiagnostic(c, {
        status: 401,
        code: "ERR_GW_AUTH_MISSING",
        error: "unauthorized",
        message: "Missing API key.",
        ownerModule: "GW",
        faultDomain: "auth",
        retryable: false,
        suggestedAction: "Provide an API key using Bearer authorization or x-api-key.",
      });
    }

    const matched = tenants.find((t) => safeEqual(t.apiKey, provided));
    if (!matched) {
      return jsonDiagnostic(c, {
        status: 401,
        code: "ERR_GW_AUTH_INVALID",
        error: "unauthorized",
        message: "Invalid API key.",
        ownerModule: "GW",
        faultDomain: "auth",
        retryable: false,
        suggestedAction: "Check the API key and tenant credentials before retrying.",
      });
    }

    c.set("tenant", matched);
    await next();
  };
}

export function createAdminAuthMiddleware(adminKey: string): MiddlewareHandler {
  return async (c, next) => {
    const provided = c.req.header("x-admin-key")?.trim();
    if (!provided || !safeEqual(provided, adminKey)) {
      return jsonDiagnostic(c, {
        status: 403,
        code: "ERR_GW_ADMIN_FORBIDDEN",
        error: "forbidden",
        message: "Valid x-admin-key is required.",
        ownerModule: "GW",
        faultDomain: "auth",
        retryable: false,
        suggestedAction: "Use the separately provisioned admin credential on the admin plane.",
      });
    }
    await next();
  };
}
