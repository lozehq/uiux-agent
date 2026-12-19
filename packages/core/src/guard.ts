import { randomUUID } from "node:crypto";
import type { AuditEvent, TenantPolicy } from "@uiux-agent/schema";
import { type GuardStateStore, InMemoryGuardStateStore } from "./guard-state.js";
import type { RegistryStore } from "./store.js";

const WILDCARD_DUMP_PATTERNS = [
  /^\*+$/,
  /^(all|list|dump|everything|export|catalog|components?)$/i,
  /^(list|show|get|dump|export)\s+(all|every|the)?\s*(components?|code|source|templates?)$/i,
  /^(全部|所有|列出全部|导出全部|全量|所有组件|全部组件)$/,
];

export interface GuardCheckResult {
  allowed: boolean;
  statusCode?: 400 | 403 | 429;
  reason?: string;
}

/**
 * Anti-Scraping & Anti-Exfiltration Guard for Plane A + Plane B APIs.
 *
 * Defends against:
 * 1. Wildcard / catalog-dumping queries ("*", "list all components", "全部组件")
 * 2. High-frequency scraping (sliding-window per-minute rate limit)
 * 3. Systematic catalog harvesting (ceiling on unique component IDs exposed per hour)
 * 4. Unauthorized namespace access or unpermitted Level-2 code export
 *
 * Counters live in a GuardStateStore. The default is process-local memory;
 * pass a SqliteGuardStateStore so limits survive restarts and are shared by
 * every gateway process using the same database file.
 */
export class AntiScrapingGuard {
  private readonly store?: RegistryStore;
  private readonly state: GuardStateStore;

  constructor(store?: RegistryStore, state: GuardStateStore = new InMemoryGuardStateStore()) {
    this.store = store;
    this.state = state;
  }

  checkNamespace(policy: TenantPolicy, namespace: string): GuardCheckResult {
    if (!policy.namespaces.includes(namespace) && !policy.namespaces.includes("*")) {
      this.audit(policy.tenantId, "guard.blocked", namespace, "blocked", {
        reason: "namespace_forbidden",
      });
      return {
        allowed: false,
        statusCode: 403,
        reason: `Tenant "${policy.tenantId}" is not authorized for namespace "${namespace}".`,
      };
    }
    return { allowed: true };
  }

  checkRateLimit(
    policy: TenantPolicy,
    namespace: string,
    now: number = Date.now(),
  ): GuardCheckResult {
    if (
      !this.state.tryConsumeRequest(
        policy.tenantId,
        now,
        60_000,
        policy.maxRequestsPerMinute,
      )
    ) {
      this.audit(policy.tenantId, "guard.blocked", namespace, "blocked", {
        reason: "rate_limit_exceeded",
        limit: policy.maxRequestsPerMinute,
      });
      return {
        allowed: false,
        statusCode: 429,
        reason: `Rate limit exceeded (${policy.maxRequestsPerMinute} req/min).`,
      };
    }

    return { allowed: true };
  }

  checkSearchIntent(
    policy: TenantPolicy,
    namespace: string,
    query: string,
  ): GuardCheckResult {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return {
        allowed: false,
        statusCode: 400,
        reason: "Search query must describe a concrete UI/UX intent.",
      };
    }

    for (const pattern of WILDCARD_DUMP_PATTERNS) {
      if (pattern.test(trimmed)) {
        this.audit(policy.tenantId, "guard.blocked", namespace, "blocked", {
          reason: "wildcard_dump_rejected",
          query: trimmed,
        });
        return {
          allowed: false,
          statusCode: 400,
          reason:
            "Bulk catalog enumeration queries are prohibited. Provide a specific UI/UX intent.",
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Tracks unique capability IDs surfaced to a tenant over a rolling 1-hour
   * window. Blocks systematic catalog harvesting while allowing normal iterative
   * design sessions over the same set of components.
   */
  recordAndCheckExposure(
    policy: TenantPolicy,
    namespace: string,
    componentIds: string[],
    now: number = Date.now(),
  ): GuardCheckResult {
    const decision = this.state.tryRecordExposure(
      policy.tenantId,
      componentIds.map((id) => `${namespace}:${id}`),
      now,
      3_600_000,
      policy.maxUniqueComponentsPerHour,
    );

    if (!decision.allowed) {
      this.audit(policy.tenantId, "guard.blocked", namespace, "blocked", {
        reason: "enumeration_ceiling_exceeded",
        uniqueCount: decision.uniqueCount,
        ceiling: policy.maxUniqueComponentsPerHour,
      });
      return {
        allowed: false,
        statusCode: 429,
        reason: `Unique capability exposure limit (${policy.maxUniqueComponentsPerHour}/hour) exceeded. Catalog harvesting is blocked.`,
      };
    }

    return { allowed: true };
  }

  /** Most recent security audit events (admin plane). Empty when no store is attached. */
  listAuditEvents(limit?: number): AuditEvent[] {
    return this.store ? this.store.listAuditEvents(limit) : [];
  }

  audit(
    tenantId: string,
    action: AuditEvent["action"],
    namespace: string,
    status: AuditEvent["status"],
    details: Record<string, unknown>,
  ): void {
    if (!this.store) return;
    this.store.recordAuditEvent({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      tenantId,
      action,
      namespace,
      status,
      details,
    });
  }
}
