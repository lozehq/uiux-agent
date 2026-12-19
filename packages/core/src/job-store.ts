import { randomUUID } from "node:crypto";
import {
  isTerminalJobEvent,
  type DiagnosticEnvelope,
  type JobEvent,
  type JobOperation,
  type JobStage,
  type JobStatus,
  type SessionGenerationResponse,
} from "@uiux-agent/schema";

/** Event payload before the store assigns its sequence id. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type JobEventInput = DistributiveOmit<JobEvent, "id">;

export interface JobRecord {
  jobId: string;
  tenantId: string;
  sessionId: string;
  namespace: string;
  operation: JobOperation;
  idempotencyKey: string;
  traceId: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  stage?: JobStage;
  percent?: number;
  revision?: number;
  result?: SessionGenerationResponse;
  httpStatus?: number;
  error?: DiagnosticEnvelope;
  /** Ordered event log; event `id` is its 1-based position. */
  events: JobEvent[];
}

export type JobEventListener = (event: JobEvent) => void;

export interface JobStoreOptions {
  /** How long a finished job (and its event log) stays readable. Default 15 minutes. */
  retentionMs?: number;
  /** Finished jobs kept per tenant before the oldest are evicted. Default 100. */
  maxFinishedJobsPerTenant?: number;
  /** Active (queued/running) jobs allowed per tenant concurrently. Default 10. */
  maxActiveJobsPerTenant?: number;
  now?: () => number;
}

interface StoredJob {
  record: JobRecord;
  finishedAtMs?: number;
  listeners: Set<JobEventListener>;
}

/**
 * IR · in-memory job state and event log behind the SSE status stream.
 *
 * Every read is keyed by tenant, so a job ID leaked to another tenant reads as
 * missing. State lives in process memory only: a restart drops running jobs
 * and their logs (the session revision itself is still committed in SQLite).
 */
export class InMemoryJobStore {
  private readonly jobs = new Map<string, StoredJob>();
  private readonly byIdempotency = new Map<string, string>();
  private readonly retentionMs: number;
  private readonly maxFinishedPerTenant: number;
  private readonly maxActivePerTenant: number;
  private readonly now: () => number;

  constructor(options: JobStoreOptions = {}) {
    this.retentionMs = options.retentionMs ?? 15 * 60 * 1000;
    this.maxFinishedPerTenant = options.maxFinishedJobsPerTenant ?? 100;
    this.maxActivePerTenant = Math.max(1, options.maxActiveJobsPerTenant ?? 10);
    this.now = options.now ?? Date.now;
  }

  activeCount(tenantId: string): number {
    let count = 0;
    for (const stored of this.jobs.values()) {
      if (stored.record.tenantId === tenantId && !isFinished(stored.record.status)) {
        count += 1;
      }
    }
    return count;
  }

  isAtActiveLimit(tenantId: string): boolean {
    return this.activeCount(tenantId) >= this.maxActivePerTenant;
  }

  create(input: {
    tenantId: string;
    sessionId: string;
    namespace: string;
    operation: JobOperation;
    idempotencyKey: string;
    traceId: string;
  }): JobRecord {
    this.sweep();
    const at = new Date(this.now()).toISOString();
    const record: JobRecord = {
      jobId: `job_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
      ...input,
      status: "queued",
      createdAt: at,
      updatedAt: at,
      events: [],
    };
    this.jobs.set(record.jobId, { record, listeners: new Set() });
    this.byIdempotency.set(idempotencyIndex(input.tenantId, input.sessionId, input.operation, input.idempotencyKey), record.jobId);
    return snapshot(record);
  }

  get(tenantId: string, jobId: string): JobRecord | undefined {
    const stored = this.read(tenantId, jobId);
    return stored ? snapshot(stored.record) : undefined;
  }

  findByIdempotencyKey(input: {
    tenantId: string;
    sessionId: string;
    operation: JobOperation;
    key: string;
  }): JobRecord | undefined {
    const jobId = this.byIdempotency.get(idempotencyIndex(input.tenantId, input.sessionId, input.operation, input.key));
    return jobId ? this.get(input.tenantId, jobId) : undefined;
  }

  /** Appends one event, updates the job status it implies and notifies subscribers. */
  append(tenantId: string, jobId: string, input: JobEventInput): JobEvent | undefined {
    const stored = this.read(tenantId, jobId);
    if (!stored || isFinished(stored.record.status)) return undefined;
    const record = stored.record;
    const event = { ...input, id: String(record.events.length + 1) } as JobEvent;
    record.events.push(event);
    record.updatedAt = new Date(this.now()).toISOString();
    applyEvent(record, event);
    if (isTerminalJobEvent(event)) stored.finishedAtMs = this.now();
    for (const listener of [...stored.listeners]) {
      try {
        listener(event);
      } catch {
        // One broken subscriber must not stop the job or other subscribers.
      }
    }
    return event;
  }

  /** Events strictly after `lastEventId` (a sequence number; 0 = from the start). */
  eventsAfter(tenantId: string, jobId: string, lastEventId: number): JobEvent[] {
    const stored = this.read(tenantId, jobId);
    if (!stored) return [];
    return stored.record.events.slice(Math.max(0, lastEventId));
  }

  subscribe(tenantId: string, jobId: string, listener: JobEventListener): () => void {
    const stored = this.read(tenantId, jobId);
    if (!stored) return () => undefined;
    stored.listeners.add(listener);
    return () => {
      stored.listeners.delete(listener);
    };
  }

  private read(tenantId: string, jobId: string): StoredJob | undefined {
    const stored = this.jobs.get(jobId);
    return stored && stored.record.tenantId === tenantId ? stored : undefined;
  }

  private sweep(): void {
    const cutoff = this.now() - this.retentionMs;
    const finishedByTenant = new Map<string, StoredJob[]>();
    for (const stored of this.jobs.values()) {
      if (stored.finishedAtMs === undefined) continue;
      if (stored.finishedAtMs <= cutoff) {
        this.evict(stored);
        continue;
      }
      const list = finishedByTenant.get(stored.record.tenantId) ?? [];
      list.push(stored);
      finishedByTenant.set(stored.record.tenantId, list);
    }
    for (const list of finishedByTenant.values()) {
      list.sort((a, b) => (a.finishedAtMs ?? 0) - (b.finishedAtMs ?? 0));
      // Leave room for the job about to be created.
      while (list.length >= this.maxFinishedPerTenant) {
        const oldest = list.shift();
        if (oldest) this.evict(oldest);
      }
    }
  }

  private evict(stored: StoredJob): void {
    const { record } = stored;
    this.jobs.delete(record.jobId);
    const index = idempotencyIndex(record.tenantId, record.sessionId, record.operation, record.idempotencyKey);
    if (this.byIdempotency.get(index) === record.jobId) this.byIdempotency.delete(index);
  }
}

function idempotencyIndex(tenantId: string, sessionId: string, operation: JobOperation, key: string): string {
  return JSON.stringify([tenantId, sessionId, operation, key]);
}

function isFinished(status: JobStatus): boolean {
  return status === "succeeded" || status === "failed";
}

function applyEvent(record: JobRecord, event: JobEvent): void {
  switch (event.type) {
    case "stage.progress":
      record.status = "running";
      record.stage = event.data.stage;
      record.percent = event.data.percent;
      return;
    case "preview.ready":
      record.status = "running";
      record.revision = event.data.revision;
      return;
    case "job.completed":
      record.status = "succeeded";
      record.percent = 100;
      record.revision = event.data.revision;
      record.result = event.data.result;
      return;
    case "job.failed":
      record.status = "failed";
      record.httpStatus = event.data.httpStatus;
      record.error = event.data.error;
      return;
  }
}

function snapshot(record: JobRecord): JobRecord {
  return structuredClone(record);
}
