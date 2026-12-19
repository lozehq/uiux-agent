import { TenantPolicySchema, type TenantPolicy } from "@uiux-agent/schema";
import { z } from "zod";

const DEV_TENANT_KEY = "uiux_client_dev_key";
const DEV_ADMIN_KEY = "uiux_admin_dev_key";
const DEV_SIGNING_SECRET = "dev-signing-secret-change-in-production";

export interface ServerSecurityConfig {
  tenants: TenantPolicy[];
  adminKey: string;
  signingSecret: string;
}

function isProduction(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV?.trim().toLowerCase() === "production";
}

const LOOPBACK_HOSTS = new Set(["localhost", "::1", "[::1]"]);

/** True only for addresses that are not reachable from other machines. */
export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return LOOPBACK_HOSTS.has(normalized) || /^127(?:\.\d{1,3}){3}$/.test(normalized);
}

/**
 * Development defaults are only safe while the gateway listens on loopback.
 * Binding to any other address requires real secrets, unless the operator
 * opts in explicitly with UIUX_ALLOW_DEV_DEFAULTS=1 (e.g. inside a private
 * container network).
 */
function developmentDefaultsAllowed(env: NodeJS.ProcessEnv): boolean {
  if (isProduction(env)) return false;
  if (env["UIUX_ALLOW_DEV_DEFAULTS"]?.trim() === "1") return true;
  return isLoopbackHost(env["UIUX_HOST"] ?? "127.0.0.1");
}

function parseTenants(
  raw: string | undefined,
  production = false,
): TenantPolicy[] {
  try {
    if (!raw) {
      return [
        TenantPolicySchema.parse({
          tenantId: "tenant-dev",
          apiKey: DEV_TENANT_KEY,
          namespaces: ["default"],
          allowSpecializedExport: false,
          allowHostSourceExport: false,
          maxRequestsPerMinute: 60,
          maxUniqueComponentsPerHour: 30,
        }),
      ];
    }
    return z.array(TenantPolicySchema).min(1).parse(JSON.parse(raw));
  } catch (error) {
    if (production) {
      throw new Error(
        "Invalid production configuration: UIUX_TENANT_KEYS_JSON.",
      );
    }
    throw error;
  }
}

function requiredProductionValue(
  env: NodeJS.ProcessEnv,
  name: string,
): string {
  const value = env[name];
  if (!value || !value.trim()) {
    throw new Error(
      `Missing required production configuration: ${name}. ` +
        "It is required when NODE_ENV=production or UIUX_HOST is not a loopback address.",
    );
  }
  return value;
}

function rejectDevelopmentDefault(value: string, name: string): void {
  if (
    value === DEV_ADMIN_KEY ||
    value === DEV_SIGNING_SECRET ||
    value === DEV_TENANT_KEY
  ) {
    throw new Error(`Development default is not allowed in production: ${name}.`);
  }
}

/** Load security configuration without opening a database, starting a listener, or logging secrets. */
export function loadServerSecurityConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerSecurityConfig {
  if (developmentDefaultsAllowed(env)) {
    return {
      tenants: parseTenants(env["UIUX_TENANT_KEYS_JSON"]),
      adminKey: env["UIUX_ADMIN_KEY"] ?? DEV_ADMIN_KEY,
      signingSecret: env["UIUX_SIGNING_SECRET"] ?? DEV_SIGNING_SECRET,
    };
  }

  const rawTenants = requiredProductionValue(env, "UIUX_TENANT_KEYS_JSON");
  const adminKey = requiredProductionValue(env, "UIUX_ADMIN_KEY");
  const signingSecret = requiredProductionValue(env, "UIUX_SIGNING_SECRET");
  const tenants = parseTenants(rawTenants, true);

  rejectDevelopmentDefault(adminKey, "UIUX_ADMIN_KEY");
  rejectDevelopmentDefault(signingSecret, "UIUX_SIGNING_SECRET");
  for (const tenant of tenants) {
    rejectDevelopmentDefault(tenant.apiKey, "UIUX_TENANT_KEYS_JSON");
  }

  return { tenants, adminKey, signingSecret };
}
