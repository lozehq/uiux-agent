export interface StoredPreviewArtifact {
  artifactId: string;
  tenantId: string;
  namespace: string;
  title: string;
  html: string;
  createdAt: number;
  expiresAt: number;
}

export interface ArtifactStoreOptions {
  defaultTtlMs?: number;
  /** Total previews held across all tenants. */
  maxEntries?: number;
  /** Previews one tenant may hold at once; its own oldest is evicted first. */
  maxEntriesPerTenant?: number;
}

/**
 * Short-lived preview artifact store holding compiled Level-1 HTML bundles.
 * Enforces TTL expiry and tenant binding so preview links cannot be reused
 * indefinitely or across tenants. Capacity is shared fairly: a tenant that
 * hits its own cap only evicts its own oldest preview, and when the store as a
 * whole is full the tenant holding the most previews gives one up, so a single
 * noisy tenant cannot push other tenants' live preview links out.
 */
export class PreviewArtifactStore {
  private readonly items = new Map<string, StoredPreviewArtifact>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;
  private readonly maxEntriesPerTenant: number;

  constructor(options: ArtifactStoreOptions = {}) {
    this.defaultTtlMs = options.defaultTtlMs ?? 30 * 60 * 1000;
    this.maxEntries = Math.max(1, options.maxEntries ?? 250);
    this.maxEntriesPerTenant = Math.max(
      1,
      Math.min(options.maxEntriesPerTenant ?? 50, this.maxEntries),
    );
  }

  save(input: {
    artifactId: string;
    tenantId: string;
    namespace: string;
    title: string;
    html: string;
    ttlMs?: number;
  }): StoredPreviewArtifact {
    this.pruneExpired();
    // Re-saving an id replaces it rather than taking a second slot.
    this.items.delete(input.artifactId);

    if (this.countForTenant(input.tenantId) >= this.maxEntriesPerTenant) {
      this.evictOldestOf(input.tenantId);
    }
    if (this.items.size >= this.maxEntries) {
      this.evictOldestOf(this.largestTenant());
    }

    const now = Date.now();
    const record: StoredPreviewArtifact = {
      artifactId: input.artifactId,
      tenantId: input.tenantId,
      namespace: input.namespace,
      title: input.title,
      html: input.html,
      createdAt: now,
      expiresAt: now + (input.ttlMs ?? this.defaultTtlMs),
    };
    this.items.set(record.artifactId, record);
    return record;
  }

  get(
    artifactId: string,
    expectedTenantId?: string,
    now: number = Date.now(),
  ): StoredPreviewArtifact | null {
    const item = this.items.get(artifactId);
    if (!item) return null;
    if (item.expiresAt < now) {
      this.items.delete(artifactId);
      return null;
    }
    if (expectedTenantId && item.tenantId !== expectedTenantId) {
      return null;
    }
    return item;
  }

  delete(artifactId: string, expectedTenantId?: string): boolean {
    const item = this.items.get(artifactId);
    if (!item || (expectedTenantId && item.tenantId !== expectedTenantId)) {
      return false;
    }
    return this.items.delete(artifactId);
  }

  pruneExpired(now: number = Date.now()): number {
    let removed = 0;
    for (const [id, item] of this.items.entries()) {
      if (item.expiresAt < now) {
        this.items.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  size(): number {
    return this.items.size;
  }

  countForTenant(tenantId: string): number {
    let count = 0;
    for (const item of this.items.values()) {
      if (item.tenantId === tenantId) count += 1;
    }
    return count;
  }

  private largestTenant(): string | undefined {
    const counts = new Map<string, number>();
    let largest: string | undefined;
    let largestCount = 0;
    for (const item of this.items.values()) {
      const next = (counts.get(item.tenantId) ?? 0) + 1;
      counts.set(item.tenantId, next);
      if (next > largestCount) {
        largest = item.tenantId;
        largestCount = next;
      }
    }
    return largest;
  }

  /** Map iteration is insertion order, so the first match is the oldest. */
  private evictOldestOf(tenantId: string | undefined): void {
    if (tenantId === undefined) return;
    for (const [id, item] of this.items.entries()) {
      if (item.tenantId === tenantId) {
        this.items.delete(id);
        return;
      }
    }
  }
}
