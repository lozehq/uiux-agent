import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  DesignSession,
  GenerateUiRequest,
  UiIr,
  SynthesizedUiOutput,
} from "@uiux-agent/schema";
import {
  DesignSessionSchema,
  GenerateUiRequestSchema,
  UiIrSchema,
  SynthesizedUiOutputSchema,
} from "@uiux-agent/schema";

export interface DesignSessionRecord extends DesignSession {
  tenantId: string;
  generateRequest: GenerateUiRequest | null;
  /** Server-only synthesis state used by local patch operations; never publicly projected. */
  lastOutput: SynthesizedUiOutput | null;
}

export class SessionRevisionConflictError extends Error {
  constructor(readonly currentRevision: number) {
    super(`Session revision conflict. Current revision is ${currentRevision}.`);
    this.name = "SessionRevisionConflictError";
  }
}

export type IdempotencyClaim =
  | { kind: "claimed" }
  | { kind: "recovered"; artifactId?: string }
  | { kind: "replay"; response: unknown }
  | { kind: "conflict" }
  | { kind: "pending" }
  | { kind: "busy" };

export interface DesignSessionStore {
  createSession(input: { tenantId: string; namespace: string }): DesignSessionRecord;
  getSession(tenantId: string, sessionId: string): DesignSessionRecord | null;
  commitRevision(input: {
    tenantId: string;
    sessionId: string;
    baseRevision: number;
    request: GenerateUiRequest;
    uiIr: UiIr;
    artifactId: string;
    lastOutput?: SynthesizedUiOutput | null;
    recovery?: {
      operation: "generate" | "patch";
      key: string;
      fingerprint: string;
      snapshot: DesignSessionRecord;
    };
  }): DesignSessionRecord;
  setDelivery(input: {
    tenantId: string;
    sessionId: string;
    revision: number;
    previewUrl: string;
    expiresAt: string;
  }): DesignSessionRecord;
  restoreSession(snapshot: DesignSessionRecord): DesignSessionRecord | null;
  completeSessionOperation(input: {
    tenantId: string;
    sessionId: string;
    revision: number;
    previewUrl: string;
    expiresAt: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    response: unknown;
  }): DesignSessionRecord;
  claimIdempotency(input: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    now?: number;
  }): IdempotencyClaim;
  completeIdempotency(input: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    response: unknown;
  }): void;
  failIdempotency(input: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
  }): void;
  close(): void;
}

export function toPublicDesignSession(record: DesignSessionRecord): DesignSession {
  return DesignSessionSchema.parse({
    sessionId: record.sessionId,
    namespace: record.namespace,
    revision: record.revision,
    uiIr: record.uiIr,
    ...(record.artifactId ? { artifactId: record.artifactId } : {}),
    ...(record.previewUrl ? { previewUrl: record.previewUrl } : {}),
    ...(record.expiresAt ? { expiresAt: record.expiresAt } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

interface SessionRow {
  id: string;
  tenant_id: string;
  namespace: string;
  revision: number;
  request_json: string | null;
  ui_ir_json: string;
  artifact_id: string | null;
  last_output_json?: string | null;
  preview_url: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

interface IdempotencyRow {
  operation: "generate" | "patch";
  fingerprint: string;
  status: "pending" | "completed";
  response_json: string | null;
  snapshot_json: string | null;
  artifact_id: string | null;
  created_at: string;
}

const PENDING_TTL_MS = 5 * 60 * 1000;

export class SqliteDesignSessionStore implements DesignSessionStore {
  private readonly db: DatabaseSync;

  constructor(dbPath = ":memory:") {
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath, { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS design_sessions (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        namespace TEXT NOT NULL,
        revision INTEGER NOT NULL,
        request_json TEXT,
        ui_ir_json TEXT NOT NULL,
        artifact_id TEXT,
        last_output_json TEXT,
        preview_url TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_design_sessions_tenant
        ON design_sessions (tenant_id, id);

      CREATE TABLE IF NOT EXISTS session_idempotency (
        tenant_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        key TEXT NOT NULL,
        operation TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        status TEXT NOT NULL,
        response_json TEXT,
        snapshot_json TEXT,
        artifact_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, session_id, key)
      );
    `);
    const columns = this.db.prepare("PRAGMA table_info(design_sessions)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "last_output_json")) {
      this.db.exec("ALTER TABLE design_sessions ADD COLUMN last_output_json TEXT");
    }
  }

  createSession({ tenantId, namespace }: { tenantId: string; namespace: string }): DesignSessionRecord {
    const now = new Date().toISOString();
    const sessionId = randomUUID();
    const uiIr: UiIr = { nodes: [] };
    this.db.prepare(`
      INSERT INTO design_sessions (
        id, tenant_id, namespace, revision, request_json, ui_ir_json, created_at, updated_at
      ) VALUES (?, ?, ?, 0, NULL, ?, ?, ?)
    `).run(sessionId, tenantId, namespace, JSON.stringify(uiIr), now, now);
    return this.requireSession(tenantId, sessionId);
  }

  getSession(tenantId: string, sessionId: string): DesignSessionRecord | null {
    const row = this.db.prepare(
      "SELECT * FROM design_sessions WHERE id = ? AND tenant_id = ?",
    ).get(sessionId, tenantId) as SessionRow | undefined;
    return row ? this.toRecord(row) : null;
  }

  commitRevision({
    tenantId,
    sessionId,
    baseRevision,
    request,
    uiIr,
    artifactId,
    lastOutput,
    recovery,
  }: {
    tenantId: string;
    sessionId: string;
    baseRevision: number;
    request: GenerateUiRequest;
    uiIr: UiIr;
    artifactId: string;
    lastOutput?: SynthesizedUiOutput | null;
    recovery?: {
      operation: "generate" | "patch";
      key: string;
      fingerprint: string;
      snapshot: DesignSessionRecord;
    };
  }): DesignSessionRecord {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.db.prepare(`
        UPDATE design_sessions
        SET revision = revision + 1, request_json = ?, ui_ir_json = ?, artifact_id = ?, last_output_json = ?, updated_at = ?
        WHERE id = ? AND tenant_id = ? AND revision = ?
      `).run(
        JSON.stringify(request),
        JSON.stringify(uiIr),
        artifactId,
        lastOutput ? JSON.stringify(lastOutput) : null,
        new Date().toISOString(),
        sessionId,
        tenantId,
        baseRevision,
      );
      if (result.changes !== 1) {
        const current = this.getSession(tenantId, sessionId);
        throw new SessionRevisionConflictError(current?.revision ?? baseRevision);
      }
      if (recovery) {
        const snapshotResult = this.db.prepare(`
          UPDATE session_idempotency
          SET snapshot_json = ?, artifact_id = ?, updated_at = ?
          WHERE tenant_id = ? AND session_id = ? AND key = ? AND operation = ? AND fingerprint = ? AND status = 'pending'
        `).run(
          JSON.stringify(recovery.snapshot),
          artifactId,
          new Date().toISOString(),
          tenantId,
          sessionId,
          recovery.key,
          recovery.operation,
          recovery.fingerprint,
        );
        if (snapshotResult.changes !== 1) {
          throw new Error("Idempotency recovery snapshot could not be saved.");
        }
      }
      const committed = this.requireSession(tenantId, sessionId);
      this.db.exec("COMMIT");
      return committed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  setDelivery({
    tenantId,
    sessionId,
    revision,
    previewUrl,
    expiresAt,
  }: {
    tenantId: string;
    sessionId: string;
    revision: number;
    previewUrl: string;
    expiresAt: string;
  }): DesignSessionRecord {
    const result = this.db.prepare(`
      UPDATE design_sessions
      SET preview_url = ?, expires_at = ?, updated_at = ?
      WHERE id = ? AND tenant_id = ? AND revision = ?
    `).run(previewUrl, expiresAt, new Date().toISOString(), sessionId, tenantId, revision);
    if (result.changes !== 1) {
      const current = this.getSession(tenantId, sessionId);
      throw new SessionRevisionConflictError(current?.revision ?? revision);
    }
    return this.requireSession(tenantId, sessionId);
  }

  completeSessionOperation({
    tenantId,
    sessionId,
    revision,
    previewUrl,
    expiresAt,
    key,
    operation,
    fingerprint,
    response,
  }: {
    tenantId: string;
    sessionId: string;
    revision: number;
    previewUrl: string;
    expiresAt: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    response: unknown;
  }): DesignSessionRecord {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const delivery = this.db.prepare(`
        UPDATE design_sessions
        SET preview_url = ?, expires_at = ?, updated_at = ?
        WHERE id = ? AND tenant_id = ? AND revision = ?
      `).run(previewUrl, expiresAt, new Date().toISOString(), sessionId, tenantId, revision);
      if (delivery.changes !== 1) {
        const current = this.getSession(tenantId, sessionId);
        throw new SessionRevisionConflictError(current?.revision ?? revision);
      }

      const completed = this.db.prepare(`
        UPDATE session_idempotency
        SET status = 'completed', response_json = ?, updated_at = ?
        WHERE tenant_id = ? AND session_id = ? AND key = ? AND operation = ? AND fingerprint = ? AND status = 'pending'
      `).run(
        JSON.stringify(response),
        new Date().toISOString(),
        tenantId,
        sessionId,
        key,
        operation,
        fingerprint,
      );
      if (completed.changes !== 1) {
        throw new Error("Idempotency completion state mismatch.");
      }
      const committed = this.requireSession(tenantId, sessionId);
      this.db.exec("COMMIT");
      return committed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  restoreSession(snapshot: DesignSessionRecord): DesignSessionRecord | null {
    const result = this.db.prepare(`
      UPDATE design_sessions
      SET revision = ?, request_json = ?, ui_ir_json = ?, artifact_id = ?, last_output_json = ?, preview_url = ?, expires_at = ?, updated_at = ?
      WHERE id = ? AND tenant_id = ? AND revision = ?
    `).run(
      snapshot.revision,
      snapshot.generateRequest ? JSON.stringify(snapshot.generateRequest) : null,
      JSON.stringify(snapshot.uiIr),
      snapshot.artifactId ?? null,
      snapshot.lastOutput ? JSON.stringify(snapshot.lastOutput) : null,
      snapshot.previewUrl ?? null,
      snapshot.expiresAt ?? null,
      new Date().toISOString(),
      snapshot.sessionId,
      snapshot.tenantId,
      snapshot.revision + 1,
    );
    return result.changes === 1 ? this.requireSession(snapshot.tenantId, snapshot.sessionId) : null;
  }

  claimIdempotency({
    tenantId,
    sessionId,
    key,
    operation,
    fingerprint,
    now = Date.now(),
  }: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    now?: number;
  }): IdempotencyClaim {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db.prepare(
        "SELECT operation, fingerprint, status, response_json, snapshot_json, artifact_id, created_at FROM session_idempotency WHERE tenant_id = ? AND session_id = ? AND key = ?",
      ).get(tenantId, sessionId, key) as IdempotencyRow | undefined;
      let recoveredArtifactId: string | undefined;

      if (existing) {
        if (existing.operation !== operation || existing.fingerprint !== fingerprint) {
          this.db.exec("COMMIT");
          return { kind: "conflict" };
        }
        if (existing.status === "completed" && existing.response_json) {
          const response = JSON.parse(existing.response_json) as unknown;
          this.db.exec("COMMIT");
          return { kind: "replay", response };
        }
        if (Date.parse(existing.created_at) > now - PENDING_TTL_MS) {
          this.db.exec("COMMIT");
          return { kind: "pending" };
        }

        if (existing.snapshot_json) {
          const snapshot = JSON.parse(existing.snapshot_json) as DesignSessionRecord;
          this.restoreSession(snapshot);
          recoveredArtifactId = existing.artifact_id ?? undefined;
        }
        this.db.prepare(
          "DELETE FROM session_idempotency WHERE tenant_id = ? AND session_id = ? AND key = ?",
        ).run(tenantId, sessionId, key);
      }

      const otherPending = this.db
        .prepare(
          "SELECT created_at FROM session_idempotency WHERE tenant_id = ? AND session_id = ? AND key != ? AND status = 'pending'",
        )
        .all(tenantId, sessionId, key) as Array<{ created_at: string }>;
      if (otherPending.some((row) => Date.parse(row.created_at) > now - PENDING_TTL_MS)) {
        this.db.exec("COMMIT");
        return { kind: "busy" };
      }

      const nowIso = new Date(now).toISOString();
      this.db.prepare(`
        INSERT INTO session_idempotency (
          tenant_id, session_id, key, operation, fingerprint, status, response_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?)
      `).run(tenantId, sessionId, key, operation, fingerprint, nowIso, nowIso);
      this.db.exec("COMMIT");
      return recoveredArtifactId
        ? { kind: "recovered", artifactId: recoveredArtifactId }
        : { kind: "claimed" };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  completeIdempotency({
    tenantId,
    sessionId,
    key,
    operation,
    fingerprint,
    response,
  }: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
    response: unknown;
  }): void {
    const result = this.db.prepare(`
      UPDATE session_idempotency
      SET status = 'completed', response_json = ?, updated_at = ?
      WHERE tenant_id = ? AND session_id = ? AND key = ? AND operation = ? AND fingerprint = ? AND status = 'pending'
    `).run(
      JSON.stringify(response),
      new Date().toISOString(),
      tenantId,
      sessionId,
      key,
      operation,
      fingerprint,
    );
    if (result.changes !== 1) {
      throw new Error("Idempotency completion state mismatch.");
    }
  }

  failIdempotency({
    tenantId,
    sessionId,
    key,
    operation,
    fingerprint,
  }: {
    tenantId: string;
    sessionId: string;
    key: string;
    operation: "generate" | "patch";
    fingerprint: string;
  }): void {
    this.db.prepare(`
      DELETE FROM session_idempotency
      WHERE tenant_id = ? AND session_id = ? AND key = ? AND operation = ? AND fingerprint = ? AND status = 'pending'
    `).run(tenantId, sessionId, key, operation, fingerprint);
  }

  close(): void {
    this.db.close();
  }

  private requireSession(tenantId: string, sessionId: string): DesignSessionRecord {
    const record = this.getSession(tenantId, sessionId);
    if (!record) throw new Error("Session could not be loaded after write.");
    return record;
  }

  private toRecord(row: SessionRow): DesignSessionRecord {
    return {
      sessionId: row.id,
      tenantId: row.tenant_id,
      namespace: row.namespace,
      revision: row.revision,
      uiIr: UiIrSchema.parse(JSON.parse(row.ui_ir_json)),
      generateRequest: row.request_json
        ? GenerateUiRequestSchema.parse(JSON.parse(row.request_json))
        : null,
      lastOutput: row.last_output_json
        ? SynthesizedUiOutputSchema.parse(JSON.parse(row.last_output_json))
        : null,
      ...(row.artifact_id ? { artifactId: row.artifact_id } : {}),
      ...(row.preview_url ? { previewUrl: row.preview_url } : {}),
      ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
