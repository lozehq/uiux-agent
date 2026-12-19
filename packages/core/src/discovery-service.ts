import {
  type CapabilitySearchRequest,
  type CapabilitySearchResponse,
  type DesignTokenDomain,
  DesignTokenDomainSchema,
  type DesignTokenSystem,
  type DiagnosticTargetRef,
  type TaxonomyResponse,
} from "@uiux-agent/schema";
import type { HybridRetriever } from "./retriever.js";
import type { RegistryStore } from "./store.js";

export type DiscoveryErrorCode = "ERR_DISC_TOKENS_NOT_FOUND" | "ERR_DISC_INVALID_TOKEN_DOMAIN";

/** A DISC failure the gateway turns into a DiagnosticEnvelope. */
export class DiscoveryError extends Error {
  readonly name = "DiscoveryError";
  constructor(readonly details: {
    code: DiscoveryErrorCode;
    httpStatus: 400 | 404;
    error: "not_found" | "validation_error";
    message: string;
    targetRef: DiagnosticTargetRef;
    suggestedAction: string;
  }) {
    super(details.message);
  }
}

export interface DomainTokens {
  namespace: string;
  version: DesignTokenSystem["version"];
  domain: DesignTokenDomain;
  tokens: DesignTokenSystem["domains"][DesignTokenDomain] | Record<string, never>;
  updatedAt: DesignTokenSystem["updatedAt"];
}

/**
 * Layer 3 · DISC: read-only Plane A discovery (taxonomy, capability search,
 * design tokens, public summaries). The gateway reaches the registry only
 * through this service, and every value it returns is a public projection
 * with zero mother source.
 */
export class DiscoveryService {
  constructor(
    private readonly store: RegistryStore,
    private readonly retriever: HybridRetriever,
  ) {}

  getTaxonomy(namespace: string): TaxonomyResponse {
    return this.store.getTaxonomy(namespace);
  }

  searchCapabilities(request: CapabilitySearchRequest): Promise<CapabilitySearchResponse> {
    return this.retriever.search(request);
  }

  /** Whole token system, or one domain of it when `domain` is given. */
  getTokens(namespace: string): DesignTokenSystem;
  getTokens(namespace: string, domain: string | undefined): DesignTokenSystem | DomainTokens;
  getTokens(namespace: string, domain?: string): DesignTokenSystem | DomainTokens {
    const tokens = this.store.getDesignTokens(namespace);
    if (!tokens) {
      throw new DiscoveryError({
        code: "ERR_DISC_TOKENS_NOT_FOUND",
        httpStatus: 404,
        error: "not_found",
        message: `No design tokens configured for namespace "${namespace}".`,
        targetRef: { namespace },
        suggestedAction: "Configure design tokens for this namespace or choose another namespace.",
      });
    }
    if (domain === undefined) return tokens;

    const parsed = DesignTokenDomainSchema.safeParse(domain);
    if (!parsed.success) {
      throw new DiscoveryError({
        code: "ERR_DISC_INVALID_TOKEN_DOMAIN",
        httpStatus: 400,
        error: "validation_error",
        message: `Unknown token domain "${domain}".`,
        targetRef: { namespace, field: "domain" },
        suggestedAction: "Use one of the supported design token domains.",
      });
    }
    return {
      namespace: tokens.namespace,
      version: tokens.version,
      domain: parsed.data,
      tokens: tokens.domains[parsed.data] ?? {},
      updatedAt: tokens.updatedAt,
    };
  }

  /** The subset of `ids` that are real registry assets (virtual "create" nodes drop out). */
  filterKnownCapabilityIds(namespace: string, ids: string[]): string[] {
    if (ids.length === 0) return [];
    return this.store.getPublicContractsByIds(namespace, ids).map((contract) => contract.id);
  }

  /** Public one-line summary of a capability, if it exists. */
  getPublicSummary(namespace: string, componentId: string): string | undefined {
    return this.store.getPublicContract(namespace, componentId)?.summary;
  }
}
