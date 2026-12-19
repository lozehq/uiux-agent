import { z } from "zod";
import { DiagnosticEnvelopeSchema } from "./diagnostics.js";
import { SessionGenerationResponseSchema, UiIrNodeSchema } from "./session.js";

/**
 * IR · async session jobs and their SSE status stream (`GET /v1/jobs/:jobId/events`).
 *
 * Phase 1 only has Tier 1 (G1/G2) gates, so the stream carries `stage.progress`,
 * `preview.ready` and one terminal event. `gate.refined` / `gate.retrying` belong
 * to the Tier 2 deep gates and are [Later].
 */
export const JobOperationSchema = z.enum(["generate", "patch"]);
export type JobOperation = z.infer<typeof JobOperationSchema>;

export const JobStatusSchema = z.enum(["queued", "running", "succeeded", "failed"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

/** Public pipeline stages; internal trace step names are never streamed. */
export const JobStageSchema = z.enum(["understand", "match", "plan", "resolve", "compose", "engineer"]);
export type JobStage = z.infer<typeof JobStageSchema>;

export const JobEventTypeSchema = z.enum([
  "stage.progress",
  "preview.ready",
  "job.completed",
  "job.failed",
]);
export type JobEventType = z.infer<typeof JobEventTypeSchema>;

export const StageProgressEventDataSchema = z.object({
  jobId: z.string().min(1),
  stage: JobStageSchema,
  percent: z.number().int().min(0).max(100),
  traceId: z.string().min(1),
});

export const PreviewReadyEventDataSchema = z.object({
  jobId: z.string().min(1),
  sessionId: z.string().min(1),
  revision: z.number().int().positive(),
  artifactId: z.string().min(1),
  previewUrl: z.string().min(1),
  expiresAt: z.string(),
  uiIrNodes: z.array(UiIrNodeSchema),
});

export const JobCompletedEventDataSchema = z.object({
  jobId: z.string().min(1),
  sessionId: z.string().min(1),
  revision: z.number().int().positive(),
  /** Same body the synchronous endpoint returns with HTTP 201. */
  result: SessionGenerationResponseSchema,
});

export const JobFailedEventDataSchema = z.object({
  jobId: z.string().min(1),
  sessionId: z.string().min(1),
  /** HTTP status the synchronous endpoint would have returned. */
  httpStatus: z.number().int().min(400).max(599),
  error: DiagnosticEnvelopeSchema,
});

/** `id` is the SSE event id: a per-job sequence number used for `Last-Event-ID`. */
export const JobEventSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string().regex(/^\d+$/), type: z.literal("stage.progress"), data: StageProgressEventDataSchema }),
  z.object({ id: z.string().regex(/^\d+$/), type: z.literal("preview.ready"), data: PreviewReadyEventDataSchema }),
  z.object({ id: z.string().regex(/^\d+$/), type: z.literal("job.completed"), data: JobCompletedEventDataSchema }),
  z.object({ id: z.string().regex(/^\d+$/), type: z.literal("job.failed"), data: JobFailedEventDataSchema }),
]);
export type JobEvent = z.infer<typeof JobEventSchema>;

export function isTerminalJobEvent(event: Pick<JobEvent, "type">): boolean {
  return event.type === "job.completed" || event.type === "job.failed";
}

/** HTTP 202 body of `POST /v1/sessions/:id/{generate,patch}` with `Prefer: respond-async`. */
export const JobHandleSchema = z.object({
  jobId: z.string().min(1),
  sessionId: z.string().min(1),
  operation: JobOperationSchema,
  status: JobStatusSchema,
  statusUrl: z.string().min(1),
  eventsUrl: z.string().min(1),
  createdAt: z.string(),
});
export type JobHandle = z.infer<typeof JobHandleSchema>;

/** Polling view: `GET /v1/jobs/:jobId`. */
export const JobStatusResponseSchema = JobHandleSchema.extend({
  updatedAt: z.string(),
  /** Id of the newest event, usable as `Last-Event-ID`; "0" before any event. */
  lastEventId: z.string().regex(/^\d+$/),
  stage: JobStageSchema.optional(),
  percent: z.number().int().min(0).max(100).optional(),
  revision: z.number().int().positive().optional(),
  result: SessionGenerationResponseSchema.optional(),
  httpStatus: z.number().int().min(400).max(599).optional(),
  error: DiagnosticEnvelopeSchema.optional(),
});
export type JobStatusResponse = z.infer<typeof JobStatusResponseSchema>;
