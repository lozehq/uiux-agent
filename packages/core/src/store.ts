import type {
  AuditEvent,
  CapabilitySearchFilters,
  DesignTokenSystem,
  DualPlaneComponentAsset,
  PrivateComponentVaultRecord,
  PrivateSharedModule,
  PublicComponentContract,
  TaxonomyResponse,
} from "@uiux-agent/schema";

export interface FtsMatch {
  id: string;
  bm25Rank: number;
}

export interface VectorRecord {
  id: string;
  vector: number[];
}

export interface PrivateBundleClosure {
  components: PrivateComponentVaultRecord[];
  sharedModules: PrivateSharedModule[];
  mergedExternalDeps: Record<string, string>;
  missingInternalDeps: string[];
}

/**
 * Dual-Plane Storage Abstraction.
 *
 * Implementations MUST keep Plane A (PublicContract) reads completely isolated
 * from Plane B (PrivateVault) source code reads.
 *
 * Production deployments can implement this interface with PostgreSQL + pgvector
 * while local dev/CI uses the zero-dependency built-in SqliteRegistryStore.
 */
export interface RegistryStore {
  // ---- Plane A: Public Contract Surface (ZERO source code) ----
  getTaxonomy(namespace: string): TaxonomyResponse;
  getPublicContract(
    namespace: string,
    id: string,
  ): PublicComponentContract | null;
  getPublicContractsByIds(
    namespace: string,
    ids: string[],
    filters?: CapabilitySearchFilters,
  ): PublicComponentContract[];
  listPublicContractsByFilter(
    namespace: string,
    filters?: CapabilitySearchFilters,
  ): PublicComponentContract[];
  searchFts(
    namespace: string,
    normalizedQuery: string,
    limit: number,
  ): FtsMatch[];
  getEmbeddings(namespace: string, ids: string[]): VectorRecord[];
  getDesignTokens(namespace: string): DesignTokenSystem | null;

  // ---- Plane B: SERVER-ONLY Private Component Vault ----
  getPrivateVault(
    namespace: string,
    id: string,
  ): PrivateComponentVaultRecord | null;
  getPrivateBundleClosure(
    namespace: string,
    componentIds: string[],
  ): PrivateBundleClosure;
  getContentHash(namespace: string, id: string): string | null;

  // ---- Admin Write Surface (Ingestion Only) ----
  upsertDualPlaneAsset(asset: DualPlaneComponentAsset): void;
  upsertSharedModule(mod: PrivateSharedModule): void;
  upsertDesignTokens(tokens: DesignTokenSystem): void;
  /** Remove components from both planes (contract, search, embedding, vault). Returns how many existed. */
  removeComponents?(namespace: string, ids: string[]): number;

  // ---- Security Audit Log ----
  recordAuditEvent(event: AuditEvent): void;
  listAuditEvents(limit?: number): AuditEvent[];

  close(): void;
}
