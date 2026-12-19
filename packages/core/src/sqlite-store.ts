import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type AuditEvent,
  type CapabilitySearchFilters,
  type DesignTokenDomain,
  type DesignTokenSystem,
  DesignTokenSystemSchema,
  type DualPlaneComponentAsset,
  type PrivateComponentVaultRecord,
  PrivateComponentVaultSchema,
  type PrivateSharedModule,
  PrivateSharedModuleSchema,
  type PublicComponentContract,
  PublicComponentContractSchema,
  type TaxonomyResponse,
  TaxonomyResponseSchema,
  projectPublicContract,
} from "@uiux-agent/schema";
import type {
  FtsMatch,
  PrivateBundleClosure,
  RegistryStore,
  VectorRecord,
} from "./store.js";

const CJK_REGEX = /[一-鿿㐀-䶿]+/g;
const LATIN_TOKEN_REGEX = /[a-z0-9][a-z0-9_-]*/gi;

/**
 * Produces bilingual search tokens (Latin words + CJK bigrams & unigrams) so
 * SQLite FTS5 unicode61 matches both English technical terms and Chinese UI/UX
 * queries reliably without external ICU/jieba extensions.
 */
export function buildBilingualSearchTokens(text: string): string {
  const tokens: string[] = [];
  const lower = text.toLowerCase();

  const latinMatches = lower.match(LATIN_TOKEN_REGEX);
  if (latinMatches) {
    for (const token of latinMatches) {
      tokens.push(token);
      if (token.includes("-") || token.includes("_")) {
        for (const part of token.split(/[-_]+/)) {
          if (part.length >= 2) tokens.push(part);
        }
      }
    }
  }

  const cjkRuns = text.match(CJK_REGEX);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run);
        continue;
      }
      for (let i = 0; i < run.length; i++) {
        const ch = run[i];
        if (ch) tokens.push(ch);
        if (i + 1 < run.length) {
          tokens.push(run.slice(i, i + 2));
        }
      }
    }
  }

  return tokens.join(" ");
}

/**
 * Converts a user query into a safe FTS5 MATCH expression using OR across
 * extracted bilingual tokens (with CJK bigrams preferred over noisy single chars
 * when the run has >= 2 characters).
 */
export function buildSafeFtsQuery(rawQuery: string): string {
  const terms = new Set<string>();
  const lower = rawQuery.toLowerCase();

  const latinMatches = lower.match(LATIN_TOKEN_REGEX);
  if (latinMatches) {
    for (const token of latinMatches) {
      if (token.length >= 2) {
        terms.add(token);
      }
    }
  }

  const cjkRuns = rawQuery.match(CJK_REGEX);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        terms.add(run);
      } else {
        for (let i = 0; i < run.length - 1; i++) {
          terms.add(run.slice(i, i + 2));
        }
      }
    }
  }

  if (terms.size === 0) return "";
  return Array.from(terms)
    .slice(0, 24)
    .map((term) => `"${term.replaceAll('"', "")}"`)
    .join(" OR ");
}

export class SqliteRegistryStore implements RegistryStore {
  private readonly db: DatabaseSync;
  private mutationVersion = 0;
  private readonly taxonomyCache = new Map<
    string,
    { mutationVersion: number; dataVersion: number; value: TaxonomyResponse }
  >();

  constructor(dbPath: string = ":memory:") {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath, { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      -- PLANE A: Public Component Contracts (strictly ZERO source code)
      CREATE TABLE IF NOT EXISTS public_contracts (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        tier TEXT NOT NULL,
        category TEXT NOT NULL,
        framework TEXT NOT NULL,
        style_system TEXT NOT NULL,
        quality_score REAL NOT NULL,
        contract_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id)
      );

      CREATE INDEX IF NOT EXISTS idx_public_contracts_ns_cat
        ON public_contracts (namespace, category, tier);

      -- Bilingual FTS5 index over sanitized contract metadata ONLY (no raw source code)
      CREATE VIRTUAL TABLE IF NOT EXISTS contracts_fts USING fts5(
        namespace UNINDEXED,
        id UNINDEXED,
        title_tokens,
        semantic_tokens,
        tag_tokens,
        props_tokens,
        tokenize = 'unicode61'
      );

      -- Optional semantic embedding vectors (for hybrid BM25 + Vector RRF)
      CREATE TABLE IF NOT EXISTS contract_embeddings (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        vector_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id)
      );

      -- PLANE B: SERVER-ONLY Private Component Vault (raw source code & extension internals)
      CREATE TABLE IF NOT EXISTS private_vault (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        vault_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id)
      );

      -- PLANE B: Shared internal utility/hook modules (for transitive dependency closure)
      CREATE TABLE IF NOT EXISTS private_shared_modules (
        namespace TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        module_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, relative_path)
      );

      -- Design Token Systems per namespace
      CREATE TABLE IF NOT EXISTS design_tokens (
        namespace TEXT PRIMARY KEY,
        tokens_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- Security Audit Trail
      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        action TEXT NOT NULL,
        namespace TEXT NOT NULL,
        status TEXT NOT NULL,
        details_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_events_ts
        ON audit_events (timestamp DESC);
    `);
  }

  private readDataVersion(): number {
    const row = this.db.prepare("PRAGMA data_version").get() as { data_version?: number } | undefined;
    return typeof row?.data_version === "number" ? row.data_version : 0;
  }

  private invalidateTaxonomyCache(namespace: string): void {
    this.mutationVersion += 1;
    this.taxonomyCache.delete(namespace);
  }

  getTaxonomy(namespace: string): TaxonomyResponse {
    const dataVersion = this.readDataVersion();
    const cached = this.taxonomyCache.get(namespace);
    if (
      cached &&
      cached.mutationVersion === this.mutationVersion &&
      cached.dataVersion === dataVersion
    ) {
      return structuredClone(cached.value);
    }

    const rows = this.db
      .prepare(
        "SELECT category, tier, framework, contract_json FROM public_contracts WHERE namespace = ?",
      )
      .all(namespace) as Array<{
      category: string;
      tier: string;
      framework: string;
      contract_json: string;
    }>;
    const categoryCounts = new Map<string, number>();
    const tiers: Record<string, number> = {};
    const frameworks: Record<string, number> = {};
    const primitives = new Set<string>();
    const visualTags = new Set<string>();

    for (const row of rows) {
      categoryCounts.set(row.category, (categoryCounts.get(row.category) ?? 0) + 1);
      tiers[row.tier] = (tiers[row.tier] ?? 0) + 1;
      frameworks[row.framework] = (frameworks[row.framework] ?? 0) + 1;
      const parsed: unknown = JSON.parse(row.contract_json);
      if (parsed && typeof parsed === "object") {
        const record = parsed as {
          interactionPrimitives?: unknown;
          visualTags?: unknown;
        };
        if (Array.isArray(record.interactionPrimitives)) {
          for (const p of record.interactionPrimitives) {
            if (typeof p === "string") primitives.add(p);
          }
        }
        if (Array.isArray(record.visualTags)) {
          for (const v of record.visualTags) {
            if (typeof v === "string") visualTags.add(v);
          }
        }
      }
    }

    const tokens = this.getDesignTokens(namespace);
    const tokenDomains: DesignTokenDomain[] = tokens
      ? (Object.keys(tokens.domains) as DesignTokenDomain[])
      : [];

    const taxonomy = TaxonomyResponseSchema.parse({
      namespace,
      totalCapabilities: rows.length,
      categories: Array.from(categoryCounts.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      tiers,
      frameworks,
      interactionPrimitives: Array.from(primitives).sort(),
      visualTags: Array.from(visualTags).sort(),
      tokenDomains,
    });
    this.taxonomyCache.set(namespace, {
      mutationVersion: this.mutationVersion,
      dataVersion,
      value: taxonomy,
    });
    return structuredClone(taxonomy);
  }

  getPublicContract(
    namespace: string,
    id: string,
  ): PublicComponentContract | null {
    const stmt = this.db.prepare(
      "SELECT contract_json FROM public_contracts WHERE namespace = ? AND id = ?",
    );
    const row = stmt.get(namespace, id) as { contract_json: string } | undefined;
    if (!row) return null;
    return projectPublicContract(
      PublicComponentContractSchema.parse(JSON.parse(row.contract_json)),
    );
  }

  private buildContractFilterSql(
    namespace: string,
    filters?: CapabilitySearchFilters,
  ): { clauses: string[]; params: Array<string | number> } {
    const clauses: string[] = ["namespace = ?"];
    const params: Array<string | number> = [namespace];

    if (filters?.tier) {
      clauses.push("tier = ?");
      params.push(filters.tier);
    }
    if (filters?.category) {
      clauses.push("LOWER(category) = LOWER(?)");
      params.push(filters.category);
    }
    if (filters?.framework) {
      clauses.push("framework = ?");
      params.push(filters.framework);
    }
    if (filters?.styleSystem) {
      clauses.push("style_system = ?");
      params.push(filters.styleSystem);
    }
    if (filters?.minQualityScore !== undefined) {
      clauses.push("quality_score >= ?");
      params.push(filters.minQualityScore);
    }
    return { clauses, params };
  }

  private matchesPostFilters(
    contract: PublicComponentContract,
    filters?: CapabilitySearchFilters,
  ): boolean {
    if (filters?.interactionPrimitives?.length) {
      const set = new Set(
        contract.interactionPrimitives.map((p) => p.toLowerCase()),
      );
      const matchesAny = filters.interactionPrimitives.some((req) =>
        set.has(req.toLowerCase()),
      );
      if (!matchesAny) return false;
    }

    if (filters?.visualTags?.length) {
      const set = new Set(contract.visualTags.map((t) => t.toLowerCase()));
      const matchesAny = filters.visualTags.some((req) =>
        set.has(req.toLowerCase()),
      );
      if (!matchesAny) return false;
    }

    return true;
  }

  getPublicContractsByIds(
    namespace: string,
    ids: string[],
    filters?: CapabilitySearchFilters,
  ): PublicComponentContract[] {
    const uniqueIds = Array.from(new Set(ids.filter((id) => id.length > 0)));
    if (uniqueIds.length === 0) return [];

    const { clauses, params } = this.buildContractFilterSql(namespace, filters);
    const results: PublicComponentContract[] = [];
    const CHUNK_SIZE = 400;

    for (let offset = 0; offset < uniqueIds.length; offset += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(offset, offset + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const sql = `SELECT contract_json FROM public_contracts WHERE ${clauses.join(" AND ")} AND id IN (${placeholders})`;
      const rows = this.db.prepare(sql).all(...params, ...chunk) as Array<{
        contract_json: string;
      }>;

      for (const row of rows) {
        const contract = projectPublicContract(
          PublicComponentContractSchema.parse(JSON.parse(row.contract_json)),
        );
        if (this.matchesPostFilters(contract, filters)) {
          results.push(contract);
        }
      }
    }

    results.sort(
      (a, b) =>
        b.qualityScore - a.qualityScore ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    return results;
  }

  listPublicContractsByFilter(
    namespace: string,
    filters?: CapabilitySearchFilters,
  ): PublicComponentContract[] {
    const { clauses, params } = this.buildContractFilterSql(namespace, filters);
    const sql = `SELECT contract_json FROM public_contracts WHERE ${clauses.join(" AND ")} ORDER BY quality_score DESC, id ASC`;
    const rows = this.db.prepare(sql).all(...params) as Array<{
      contract_json: string;
    }>;

    const results: PublicComponentContract[] = [];
    for (const row of rows) {
      const contract = projectPublicContract(
        PublicComponentContractSchema.parse(JSON.parse(row.contract_json)),
      );
      if (this.matchesPostFilters(contract, filters)) {
        results.push(contract);
      }
    }
    return results;
  }

  searchFts(
    namespace: string,
    normalizedQuery: string,
    limit: number,
  ): FtsMatch[] {
    const ftsExpr = buildSafeFtsQuery(normalizedQuery);
    if (!ftsExpr) return [];

    // bm25 weights: title(3.0), semantic(2.0), tags(2.5), props(1.0)
    const stmt = this.db.prepare(`
      SELECT id, bm25(contracts_fts, 0.0, 0.0, 3.0, 2.0, 2.5, 1.0) AS rank
      FROM contracts_fts
      WHERE namespace = ? AND contracts_fts MATCH ?
      ORDER BY rank ASC
      LIMIT ?
    `);

    try {
      const rows = stmt.all(namespace, ftsExpr, limit) as Array<{
        id: string;
        rank: number;
      }>;
      return rows.map((r) => ({ id: r.id, bm25Rank: r.rank }));
    } catch {
      return [];
    }
  }

  getEmbeddings(namespace: string, ids: string[]): VectorRecord[] {
    const uniqueIds = Array.from(new Set(ids.filter((id) => id.length > 0)));
    if (uniqueIds.length === 0) return [];
    const results: VectorRecord[] = [];
    const CHUNK_SIZE = 400;
    for (let offset = 0; offset < uniqueIds.length; offset += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(offset, offset + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const stmt = this.db.prepare(
        `SELECT id, vector_json FROM contract_embeddings WHERE namespace = ? AND id IN (${placeholders})`,
      );
      const rows = stmt.all(namespace, ...chunk) as Array<{
        id: string;
        vector_json: string;
      }>;
      for (const r of rows) {
        results.push({
          id: r.id,
          vector: JSON.parse(r.vector_json) as number[],
        });
      }
    }
    return results;
  }

  getDesignTokens(namespace: string): DesignTokenSystem | null {
    const row = this.db
      .prepare("SELECT tokens_json FROM design_tokens WHERE namespace = ?")
      .get(namespace) as { tokens_json: string } | undefined;
    if (!row) return null;
    return DesignTokenSystemSchema.parse(JSON.parse(row.tokens_json));
  }

  getPrivateVault(
    namespace: string,
    id: string,
  ): PrivateComponentVaultRecord | null {
    const row = this.db
      .prepare(
        "SELECT vault_json FROM private_vault WHERE namespace = ? AND id = ?",
      )
      .get(namespace, id) as { vault_json: string } | undefined;
    if (!row) return null;
    return PrivateComponentVaultSchema.parse(JSON.parse(row.vault_json));
  }

  getPrivateBundleClosure(
    namespace: string,
    componentIds: string[],
  ): PrivateBundleClosure {
    const visitedComponents = new Set<string>();
    const visitedModules = new Set<string>();
    const components: PrivateComponentVaultRecord[] = [];
    const sharedModules: PrivateSharedModule[] = [];
    const mergedExternalDeps: Record<string, string> = {};
    const missingInternalDeps = new Set<string>();

    const componentQueue = [...componentIds];
    const moduleQueue: string[] = [];

    // Adds a component vault to the closure and enqueues all of its own
    // dependencies, whether it was reached by ID or through a module path.
    const addComponent = (record: PrivateComponentVaultRecord): void => {
      visitedComponents.add(record.id);
      components.push(record);
      for (const [pkg, version] of Object.entries(record.externalDeps)) {
        mergedExternalDeps[pkg] = version;
      }
      for (const dep of record.internalDeps) {
        if (dep.startsWith("component:")) {
          const refId = dep.slice("component:".length);
          if (!visitedComponents.has(refId)) componentQueue.push(refId);
        } else if (!visitedModules.has(dep)) {
          moduleQueue.push(dep);
        }
      }
    };

    const modStmt = this.db.prepare(
      "SELECT module_json FROM private_shared_modules WHERE namespace = ? AND relative_path = ?",
    );

    while (componentQueue.length > 0 || moduleQueue.length > 0) {
      if (componentQueue.length > 0) {
        const id = componentQueue.shift()!;
        if (visitedComponents.has(id)) continue;
        const record = this.getPrivateVault(namespace, id);
        if (!record) {
          missingInternalDeps.add(`component:${id}`);
          continue;
        }
        addComponent(record);
        continue;
      }

      const relPath = moduleQueue.shift()!;
      if (visitedModules.has(relPath)) continue;
      const row = modStmt.get(namespace, relPath) as
        | { module_json: string }
        | undefined;
      if (!row) {
        // Also check if relPath resolves to another component vault by ID
        const asComponent = this.getPrivateVault(namespace, relPath);
        if (asComponent) {
          visitedModules.add(relPath);
          if (!visitedComponents.has(asComponent.id)) addComponent(asComponent);
          continue;
        }
        missingInternalDeps.add(relPath);
        continue;
      }
      visitedModules.add(relPath);
      const parsed = PrivateSharedModuleSchema.parse(JSON.parse(row.module_json));
      sharedModules.push(parsed);
      for (const transitiveDep of parsed.internalDeps) {
        if (!visitedModules.has(transitiveDep)) {
          moduleQueue.push(transitiveDep);
        }
      }
    }

    return {
      components,
      sharedModules,
      mergedExternalDeps,
      missingInternalDeps: Array.from(missingInternalDeps),
    };
  }

  getContentHash(namespace: string, id: string): string | null {
    const row = this.db
      .prepare(
        "SELECT content_hash FROM private_vault WHERE namespace = ? AND id = ?",
      )
      .get(namespace, id) as { content_hash: string } | undefined;
    return row?.content_hash ?? null;
  }

  removeComponents(namespace: string, ids: string[]): number {
    let removed = 0;
    this.db.exec("BEGIN");
    try {
      for (const id of new Set(ids)) {
        const existed = this.db
          .prepare("DELETE FROM public_contracts WHERE namespace = ? AND id = ?")
          .run(namespace, id);
        this.db.prepare("DELETE FROM contracts_fts WHERE namespace = ? AND id = ?").run(namespace, id);
        this.db.prepare("DELETE FROM contract_embeddings WHERE namespace = ? AND id = ?").run(namespace, id);
        const vault = this.db.prepare("DELETE FROM private_vault WHERE namespace = ? AND id = ?").run(namespace, id);
        if (Number(existed.changes) > 0 || Number(vault.changes) > 0) removed++;
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (removed > 0) this.invalidateTaxonomyCache(namespace);
    return removed;
  }

  upsertDualPlaneAsset(asset: DualPlaneComponentAsset): void {
    const contract = projectPublicContract(asset.publicContract);
    const vault = PrivateComponentVaultSchema.parse(asset.privateVault);

    if (contract.id !== vault.id || contract.namespace !== vault.namespace) {
      throw new Error(
        `Dual-plane mismatch: contract (${contract.namespace}/${contract.id}) != vault (${vault.namespace}/${vault.id})`,
      );
    }

    const titleTokens = buildBilingualSearchTokens(
      `${contract.name} ${contract.displayName} ${contract.category} ${contract.tier}`,
    );
    const semanticTokens = buildBilingualSearchTokens(
      `${contract.summary} ${contract.useCases.join(" ")} ${asset.embeddingText}`,
    );
    const tagTokens = buildBilingualSearchTokens(
      `${contract.visualTags.join(" ")} ${contract.interactionPrimitives.join(" ")} ${contract.variants.join(" ")} ${contract.customizableDimensions.map((d) => `${d.key} ${d.label} ${d.description}`).join(" ")}`,
    );
    const propsTokens = buildBilingualSearchTokens(
      contract.propsContract
        .map((p) => `${p.name} ${p.type} ${p.description ?? ""}`)
        .join(" "),
    );

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `
          INSERT INTO public_contracts (
            namespace, id, name, tier, category, framework, style_system, quality_score, contract_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(namespace, id) DO UPDATE SET
            name = excluded.name,
            tier = excluded.tier,
            category = excluded.category,
            framework = excluded.framework,
            style_system = excluded.style_system,
            quality_score = excluded.quality_score,
            contract_json = excluded.contract_json,
            updated_at = excluded.updated_at
        `,
        )
        .run(
          contract.namespace,
          contract.id,
          contract.name,
          contract.tier,
          contract.category,
          contract.framework,
          contract.styleSystem,
          contract.qualityScore,
          JSON.stringify(contract),
          contract.updatedAt,
        );

      this.db
        .prepare("DELETE FROM contracts_fts WHERE namespace = ? AND id = ?")
        .run(contract.namespace, contract.id);

      this.db
        .prepare(
          `
          INSERT INTO contracts_fts (namespace, id, title_tokens, semantic_tokens, tag_tokens, props_tokens)
          VALUES (?, ?, ?, ?, ?, ?)
        `,
        )
        .run(
          contract.namespace,
          contract.id,
          titleTokens,
          semanticTokens,
          tagTokens,
          propsTokens,
        );

      if (asset.embeddingVector && asset.embeddingVector.length > 0) {
        this.db
          .prepare(
            `
            INSERT INTO contract_embeddings (namespace, id, vector_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(namespace, id) DO UPDATE SET
              vector_json = excluded.vector_json,
              updated_at = excluded.updated_at
          `,
          )
          .run(
            contract.namespace,
            contract.id,
            JSON.stringify(asset.embeddingVector),
            contract.updatedAt,
          );
      }

      this.db
        .prepare(
          `
          INSERT INTO private_vault (namespace, id, content_hash, vault_json, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(namespace, id) DO UPDATE SET
            content_hash = excluded.content_hash,
            vault_json = excluded.vault_json,
            updated_at = excluded.updated_at
        `,
        )
        .run(
          vault.namespace,
          vault.id,
          vault.contentHash,
          JSON.stringify(vault),
          vault.updatedAt,
        );

      this.db.exec("COMMIT");
      this.invalidateTaxonomyCache(contract.namespace);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  upsertSharedModule(mod: PrivateSharedModule): void {
    const parsed = PrivateSharedModuleSchema.parse(mod);
    this.db
      .prepare(
        `
        INSERT INTO private_shared_modules (namespace, relative_path, content_hash, module_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(namespace, relative_path) DO UPDATE SET
          content_hash = excluded.content_hash,
          module_json = excluded.module_json,
          updated_at = excluded.updated_at
      `,
      )
      .run(
        parsed.namespace,
        parsed.relativePath,
        parsed.contentHash,
        JSON.stringify(parsed),
        parsed.updatedAt,
      );
  }

  upsertDesignTokens(tokens: DesignTokenSystem): void {
    const parsed = DesignTokenSystemSchema.parse(tokens);
    this.db
      .prepare(
        `
        INSERT INTO design_tokens (namespace, tokens_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(namespace) DO UPDATE SET
          tokens_json = excluded.tokens_json,
          updated_at = excluded.updated_at
      `,
      )
      .run(parsed.namespace, JSON.stringify(parsed), parsed.updatedAt);
    this.invalidateTaxonomyCache(parsed.namespace);
  }

  recordAuditEvent(event: AuditEvent): void {
    this.db
      .prepare(
        `
        INSERT OR REPLACE INTO audit_events (id, timestamp, tenant_id, action, namespace, status, details_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        event.id,
        event.timestamp,
        event.tenantId,
        event.action,
        event.namespace,
        event.status,
        JSON.stringify(event.details),
      );
  }

  listAuditEvents(limit: number = 100): AuditEvent[] {
    const rows = this.db
      .prepare(
        "SELECT id, timestamp, tenant_id, action, namespace, status, details_json FROM audit_events ORDER BY timestamp DESC LIMIT ?",
      )
      .all(limit) as Array<{
      id: string;
      timestamp: string;
      tenant_id: string;
      action: AuditEvent["action"];
      namespace: string;
      status: AuditEvent["status"];
      details_json: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      tenantId: r.tenant_id,
      action: r.action,
      namespace: r.namespace,
      status: r.status,
      details: JSON.parse(r.details_json) as Record<string, unknown>,
    }));
  }

  close(): void {
    this.db.close();
  }
}
