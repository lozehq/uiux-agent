import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface ExposureDecision {
  allowed: boolean;
  /** Unique exposure keys the tenant would hold inside the window after this call. */
  uniqueCount: number;
}

/**
 * Storage for AntiScrapingGuard counters. Each method checks and records in
 * one step, so concurrent requests (or several gateway processes sharing one
 * SQLite file) cannot both slip under a limit.
 */
export interface GuardStateStore {
  /** Records one request if the tenant is still under `limit` within `windowMs`. */
  tryConsumeRequest(tenantId: string, now: number, windowMs: number, limit: number): boolean;
  /** Records exposure keys if the tenant's unique keys within `windowMs` stay at or under `ceiling`. */
  tryRecordExposure(
    tenantId: string,
    keys: string[],
    now: number,
    windowMs: number,
    ceiling: number,
  ): ExposureDecision;
}

/** Process-local counters. Lost on restart and not shared between processes. */
export class InMemoryGuardStateStore implements GuardStateStore {
  private readonly requests = new Map<string, number[]>();
  private readonly exposures = new Map<string, Map<string, number>>();

  tryConsumeRequest(tenantId: string, now: number, windowMs: number, limit: number): boolean {
    const since = now - windowMs;
    const recent = (this.requests.get(tenantId) ?? []).filter((ts) => ts >= since);
    if (recent.length >= limit) {
      this.requests.set(tenantId, recent);
      return false;
    }
    recent.push(now);
    this.requests.set(tenantId, recent);
    return true;
  }

  tryRecordExposure(
    tenantId: string,
    keys: string[],
    now: number,
    windowMs: number,
    ceiling: number,
  ): ExposureDecision {
    const since = now - windowMs;
    let exposed = this.exposures.get(tenantId);
    if (!exposed) {
      exposed = new Map();
      this.exposures.set(tenantId, exposed);
    }
    for (const [key, ts] of exposed) {
      if (ts < since) exposed.delete(key);
    }
    const projected = new Set(exposed.keys());
    for (const key of keys) projected.add(key);
    if (projected.size > ceiling) {
      return { allowed: false, uniqueCount: projected.size };
    }
    for (const key of keys) exposed.set(key, now);
    return { allowed: true, uniqueCount: projected.size };
  }
}

/**
 * SQLite-backed counters that survive restarts and are shared by every
 * gateway process that opens the same database file.
 */
export class SqliteGuardStateStore implements GuardStateStore {
  private readonly db: DatabaseSync;

  constructor(dbPath = ":memory:") {
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath, { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guard_requests (
        tenant_id TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_guard_requests_tenant_at ON guard_requests (tenant_id, at);
      CREATE TABLE IF NOT EXISTS guard_exposures (
        tenant_id TEXT NOT NULL,
        exposure_key TEXT NOT NULL,
        last_at INTEGER NOT NULL,
        PRIMARY KEY (tenant_id, exposure_key)
      );
      CREATE INDEX IF NOT EXISTS idx_guard_exposures_tenant_at ON guard_exposures (tenant_id, last_at);
    `);
  }

  private inTransaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = work();
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  tryConsumeRequest(tenantId: string, now: number, windowMs: number, limit: number): boolean {
    return this.inTransaction(() => {
      this.db
        .prepare("DELETE FROM guard_requests WHERE tenant_id = ? AND at < ?")
        .run(tenantId, now - windowMs);
      const row = this.db
        .prepare("SELECT COUNT(*) AS n FROM guard_requests WHERE tenant_id = ?")
        .get(tenantId) as { n: number };
      if (row.n >= limit) return false;
      this.db.prepare("INSERT INTO guard_requests (tenant_id, at) VALUES (?, ?)").run(tenantId, now);
      return true;
    });
  }

  tryRecordExposure(
    tenantId: string,
    keys: string[],
    now: number,
    windowMs: number,
    ceiling: number,
  ): ExposureDecision {
    return this.inTransaction(() => {
      this.db
        .prepare("DELETE FROM guard_exposures WHERE tenant_id = ? AND last_at < ?")
        .run(tenantId, now - windowMs);
      const existing = this.db
        .prepare("SELECT exposure_key FROM guard_exposures WHERE tenant_id = ?")
        .all(tenantId) as Array<{ exposure_key: string }>;
      const projected = new Set(existing.map((row) => row.exposure_key));
      for (const key of keys) projected.add(key);
      if (projected.size > ceiling) {
        return { allowed: false, uniqueCount: projected.size };
      }
      const upsert = this.db.prepare(
        `INSERT INTO guard_exposures (tenant_id, exposure_key, last_at) VALUES (?, ?, ?)
         ON CONFLICT (tenant_id, exposure_key) DO UPDATE SET last_at = excluded.last_at`,
      );
      for (const key of new Set(keys)) upsert.run(tenantId, key, now);
      return { allowed: true, uniqueCount: projected.size };
    });
  }

  close(): void {
    this.db.close();
  }
}
