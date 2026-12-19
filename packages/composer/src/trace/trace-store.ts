import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  GenerationTraceSchema,
  type GenerationTrace,
  type GenerationTraceSummary,
} from "@uiux-agent/schema";

export interface GenerationTraceStoreOptions {
  /** Traces kept in memory (newest win). */
  maxEntries?: number;
  /**
   * Optional directory where every finished trace is also written as JSON, so
   * the internal Studio (a separate process) can read it and it survives a
   * restart. Leave unset to keep traces in memory only.
   */
  directory?: string;
  /** Files kept in the directory; the oldest are removed beyond this. */
  maxFiles?: number;
}

export interface TraceListFilter {
  tenantId?: string;
  namespace?: string;
  status?: GenerationTrace["status"];
  limit?: number;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function summarizeTrace(trace: GenerationTrace): GenerationTraceSummary {
  return {
    traceId: trace.traceId,
    ...(trace.artifactId ? { artifactId: trace.artifactId } : {}),
    tenantId: trace.tenantId,
    namespace: trace.namespace,
    kind: trace.kind,
    composerMode: trace.composerMode,
    status: trace.status,
    startedAt: trace.startedAt,
    ...(trace.durationMs !== undefined ? { durationMs: trace.durationMs } : {}),
    promptPreview: trace.request.prompt.slice(0, 140),
    ...(trace.output?.title ?? trace.plan?.title ? { title: trace.output?.title ?? trace.plan?.title } : {}),
    componentIds: trace.components.map((component) => component.componentId),
    stepCount: trace.steps.length,
    selfHealAttempts: Math.max(0, Math.max(0, ...trace.steps.map((step) => step.attempt ?? 0)) - 1),
    qualityNoteCount: trace.qualityNotes.length,
  };
}

function matches(trace: GenerationTrace, filter: TraceListFilter): boolean {
  if (filter.tenantId && trace.tenantId !== filter.tenantId) return false;
  if (filter.namespace && trace.namespace !== filter.namespace) return false;
  if (filter.status && trace.status !== filter.status) return false;
  return true;
}

/**
 * Internal store for generation decision traces, bound to preview artifacts by
 * artifactId. Only the admin plane and the internal Studio read it.
 */
export class GenerationTraceStore {
  private readonly items = new Map<string, GenerationTrace>();
  private readonly byArtifact = new Map<string, string>();
  private readonly maxEntries: number;
  private readonly directory: string | undefined;
  private readonly maxFiles: number;

  constructor(options: GenerationTraceStoreOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
    this.directory = options.directory;
    this.maxFiles = Math.max(1, options.maxFiles ?? 2000);
  }

  save(trace: GenerationTrace): void {
    const parsed = GenerationTraceSchema.parse(trace);
    this.items.delete(parsed.traceId);
    this.items.set(parsed.traceId, parsed);
    if (parsed.artifactId) this.byArtifact.set(parsed.artifactId, parsed.traceId);
    while (this.items.size > this.maxEntries) {
      const oldest = this.items.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      const removed = this.items.get(oldest);
      this.items.delete(oldest);
      if (removed?.artifactId) this.byArtifact.delete(removed.artifactId);
    }
    if (this.directory) this.persist(parsed);
  }

  get(traceId: string): GenerationTrace | null {
    if (!SAFE_ID.test(traceId)) return null;
    return this.items.get(traceId) ?? (this.directory ? readTraceFile(this.directory, traceId) : null);
  }

  getByArtifact(artifactId: string): GenerationTrace | null {
    const traceId = this.byArtifact.get(artifactId);
    if (traceId) return this.get(traceId);
    if (!this.directory || !SAFE_ID.test(artifactId)) return null;
    return listTraceDirectory(this.directory, { limit: this.maxFiles })
      .map((summary) => summary.artifactId === artifactId ? readTraceFile(this.directory!, summary.traceId) : null)
      .find((trace): trace is GenerationTrace => trace !== null) ?? null;
  }

  list(filter: TraceListFilter = {}): GenerationTraceSummary[] {
    const limit = Math.max(1, Math.min(500, filter.limit ?? 50));
    const memory = [...this.items.values()].reverse().filter((trace) => matches(trace, filter));
    if (!this.directory) return memory.slice(0, limit).map(summarizeTrace);
    const seen = new Set(memory.map((trace) => trace.traceId));
    const summaries = memory.map(summarizeTrace);
    for (const summary of listTraceDirectory(this.directory, { ...filter, limit: this.maxFiles })) {
      if (!seen.has(summary.traceId)) summaries.push(summary);
    }
    return summaries
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit);
  }

  size(): number {
    return this.items.size;
  }

  private persist(trace: GenerationTrace): void {
    try {
      const dir = this.directory!;
      mkdirSync(dir, { recursive: true });
      const target = path.join(dir, `${trace.traceId}.json`);
      const temp = `${target}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(trace, null, 2), "utf8");
      renameSync(temp, target);
      this.pruneFiles(dir);
    } catch {
      // Tracing is diagnostic only: a full disk must never fail a generation.
    }
  }

  private pruneFiles(dir: string): void {
    const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
    if (files.length <= this.maxFiles) return;
    const byAge = files
      .map((name) => ({ name, mtime: statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => a.mtime - b.mtime);
    for (const file of byAge.slice(0, files.length - this.maxFiles)) {
      unlinkSync(path.join(dir, file.name));
    }
  }
}

/** Reads one trace written by a GenerationTraceStore directory. */
export function readTraceFile(directory: string, traceId: string): GenerationTrace | null {
  if (!SAFE_ID.test(traceId)) return null;
  try {
    const raw = readFileSync(path.join(directory, `${traceId}.json`), "utf8");
    const parsed = GenerationTraceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Lists trace summaries from a directory, newest first. Unreadable files are skipped. */
export function listTraceDirectory(directory: string, filter: TraceListFilter = {}): GenerationTraceSummary[] {
  let names: string[];
  try {
    names = readdirSync(directory).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
  const traces: GenerationTrace[] = [];
  for (const name of names) {
    const trace = readTraceFile(directory, name.slice(0, -".json".length));
    if (trace && matches(trace, filter)) traces.push(trace);
  }
  return traces
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, Math.max(1, filter.limit ?? 50))
    .map(summarizeTrace);
}
