import {
  type CapabilitySearchRequest,
  CapabilitySearchResponseSchema,
  type CapabilitySearchResponse,
  type DesignSession,
  DesignSessionSchema,
  type DesignTokenDomain,
  DesignTokenSystemSchema,
  type DesignTokenSystem,
  DiagnosticEnvelopeSchema,
  type DiagnosticEnvelope,
  type DiagnosticTargetRef,
  type FaultDomain,
  type GenerateUiRequest,
  GenerateUiResponseSchema,
  type GenerateUiResponse,
  type HostContextAnalyzeResponse,
  HostContextAnalyzeResponseSchema,
  type HostStackSummary,
  type JobEvent,
  JobEventSchema,
  JobEventTypeSchema,
  type JobHandle,
  JobHandleSchema,
  type JobStatusResponse,
  JobStatusResponseSchema,
  isTerminalJobEvent,
  type OwnerModule,
  type SessionGenerateRequest,
  type SessionGenerationResponse,
  SessionGenerationResponseSchema,
  type SessionPatchRequest,
  TaxonomyResponseSchema,
  type TaxonomyResponse,
} from "@uiux-agent/schema";
import { parseSseStream, type SseMessage } from "./sse.js";

export interface UiuxApiErrorDetails {
  diagnostic?: DiagnosticEnvelope;
  legacyError?: string;
  traceId?: string;
  ownerModule?: OwnerModule;
  faultDomain?: FaultDomain;
  retryable?: boolean;
  targetRef?: DiagnosticTargetRef;
  suggestedAction?: string;
}

export class UiuxApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly legacyError: string;
  readonly payload: unknown;
  readonly traceId?: string;
  readonly ownerModule?: OwnerModule;
  readonly faultDomain?: FaultDomain;
  readonly retryable: boolean;
  readonly targetRef?: DiagnosticTargetRef;
  readonly suggestedAction?: string;
  readonly diagnostic?: DiagnosticEnvelope;

  constructor(
    status: number,
    code: string,
    message: string,
    payload?: unknown,
    details: UiuxApiErrorDetails = {},
  ) {
    super(message);
    this.name = "UiuxApiError";
    this.status = status;
    this.code = details.diagnostic?.code ?? code;
    this.legacyError = details.legacyError ?? details.diagnostic?.error ?? code;
    this.payload = payload;
    this.traceId = details.traceId ?? details.diagnostic?.traceId;
    this.ownerModule = details.ownerModule ?? details.diagnostic?.ownerModule;
    this.faultDomain = details.faultDomain ?? details.diagnostic?.faultDomain;
    this.retryable =
      details.retryable ??
      details.diagnostic?.retryable ??
      (status === 429 || status >= 500);
    this.targetRef = details.targetRef ?? details.diagnostic?.targetRef;
    this.suggestedAction =
      details.suggestedAction ?? details.diagnostic?.suggestedAction;
    this.diagnostic = details.diagnostic;
  }
}

export interface UiuxCloudClientOptions {
  baseUrl: string;
  apiKey: string;
  defaultNamespace?: string;
  fetchImpl?: typeof fetch;
}

export interface UiuxRequestOptions {
  idempotencyKey?: string;
}

export interface UiuxSessionsApi {
  create(request?: { namespace?: string }): Promise<DesignSession>;
  get(sessionId: string): Promise<DesignSession>;
  generate(
    sessionId: string,
    request: SessionGenerateRequest,
    options?: UiuxRequestOptions,
  ): Promise<SessionGenerationResponse>;
  patch(
    sessionId: string,
    request: SessionPatchRequest,
    options?: UiuxRequestOptions,
  ): Promise<SessionGenerationResponse>;
  /** Starts generation as an async job (HTTP 202); follow it with `jobs.streamEvents` or `jobs.wait`. */
  startGenerate(
    sessionId: string,
    request: SessionGenerateRequest,
    options?: UiuxRequestOptions,
  ): Promise<JobHandle>;
  /** Starts a node patch as an async job (HTTP 202). */
  startPatch(
    sessionId: string,
    request: SessionPatchRequest,
    options?: UiuxRequestOptions,
  ): Promise<JobHandle>;
}

export interface UiuxStreamOptions {
  /** Resume after this event id (sent as `Last-Event-ID`). */
  lastEventId?: string;
  signal?: AbortSignal;
  /** Reconnect attempts after a dropped stream or 429/5xx before giving up. Default 3. */
  maxReconnects?: number;
  /** Delay before reconnecting; the server's SSE `retry` value overrides it. Default 1000 ms. */
  reconnectDelayMs?: number;
}

export interface UiuxWaitOptions extends UiuxStreamOptions {
  /** Called for every event, e.g. to show `stage.progress` or open the `preview.ready` URL early. */
  onEvent?: (event: JobEvent) => void;
}

export interface UiuxJobsApi {
  /** Polling view of a job; still works when SSE is blocked by a proxy. */
  get(jobId: string): Promise<JobStatusResponse>;
  /** Typed SSE events with automatic `Last-Event-ID` reconnects; ends after the terminal event. */
  streamEvents(jobId: string, options?: UiuxStreamOptions): AsyncGenerator<JobEvent>;
  /** Resolves with the 201-equivalent result, or throws `UiuxApiError` from `job.failed`. */
  wait(jobId: string, options?: UiuxWaitOptions): Promise<SessionGenerationResponse>;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function jobFailureError(httpStatus: number, diagnostic: DiagnosticEnvelope): UiuxApiError {
  return new UiuxApiError(httpStatus, diagnostic.code, diagnostic.message, diagnostic, { diagnostic });
}

function newIdempotencyKey(): string {
  return `sdk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

interface ErrorFallback {
  code: string;
  error: string;
  message: string;
  ownerModule?: OwnerModule;
  faultDomain?: FaultDomain;
  retryable?: boolean;
}

function parsePayload(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Reverse proxies and older servers may return plain text or HTML errors.
  }
  return text.trim() ? { rawBody: text.slice(0, 2048) } : {};
}

function stringField(
  payload: Record<string, unknown>,
  field: string,
): string | undefined {
  const value = payload[field];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function createApiError(
  response: Response,
  payload: Record<string, unknown>,
  fallback: ErrorFallback,
): UiuxApiError {
  const parsed = DiagnosticEnvelopeSchema.safeParse(payload);
  const diagnostic = parsed.success ? parsed.data : undefined;
  const legacyError =
    diagnostic?.error ?? stringField(payload, "error") ?? fallback.error;
  const code =
    diagnostic?.code ??
    stringField(payload, "code") ??
    stringField(payload, "error") ??
    fallback.code;

  return new UiuxApiError(
    response.status,
    code,
    diagnostic?.message ?? stringField(payload, "message") ?? fallback.message,
    payload,
    {
      diagnostic,
      legacyError,
      traceId: diagnostic?.traceId ?? response.headers.get("x-trace-id") ?? undefined,
      ownerModule: diagnostic?.ownerModule ?? fallback.ownerModule,
      faultDomain: diagnostic?.faultDomain ?? fallback.faultDomain,
      retryable:
        diagnostic?.retryable ??
        fallback.retryable ??
        (response.status === 429 || response.status >= 500),
      targetRef: diagnostic?.targetRef,
      suggestedAction: diagnostic?.suggestedAction,
    },
  );
}

/**
 * Thin Client SDK for user-side Agents.
 *
 * SECURITY: Contains ZERO component source code or private templates.
 * All capability discovery goes through Plane A (sanitized contracts) and all
 * UI synthesis executes inside the cloud Plane B vault.
 */
export class UiuxCloudClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly defaultNamespace: string;
  private readonly fetchImpl: typeof fetch;
  readonly sessions: UiuxSessionsApi;
  readonly jobs: UiuxJobsApi;

  constructor(options: UiuxCloudClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.defaultNamespace = options.defaultNamespace ?? "default";
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.sessions = {
      create: async (request = {}) => {
        const json = await this.requestJson<unknown>("/v1/sessions", {
          method: "POST",
          body: JSON.stringify({
            namespace: request.namespace ?? this.defaultNamespace,
          }),
        });
        return DesignSessionSchema.parse(json);
      },
      get: async (sessionId) => {
        const json = await this.requestJson<unknown>(
          `/v1/sessions/${encodeURIComponent(sessionId)}`,
          { method: "GET" },
        );
        return DesignSessionSchema.parse(json);
      },
      generate: async (sessionId, request, options = {}) =>
        this.requestSessionGeneration(
          `/v1/sessions/${encodeURIComponent(sessionId)}/generate`,
          request,
          options.idempotencyKey,
        ),
      patch: async (sessionId, request, options = {}) =>
        this.requestSessionGeneration(
          `/v1/sessions/${encodeURIComponent(sessionId)}/patch`,
          request,
          options.idempotencyKey,
        ),
      startGenerate: async (sessionId, request, options = {}) =>
        this.requestSessionJob(
          `/v1/sessions/${encodeURIComponent(sessionId)}/generate`,
          request,
          options.idempotencyKey,
        ),
      startPatch: async (sessionId, request, options = {}) =>
        this.requestSessionJob(
          `/v1/sessions/${encodeURIComponent(sessionId)}/patch`,
          request,
          options.idempotencyKey,
        ),
    };
    this.jobs = {
      get: async (jobId) =>
        JobStatusResponseSchema.parse(
          await this.requestJson<unknown>(`/v1/jobs/${encodeURIComponent(jobId)}`, { method: "GET" }),
        ),
      streamEvents: (jobId, options = {}) => this.streamJobEvents(jobId, options),
      wait: (jobId, options = {}) => this.waitForJob(jobId, options),
    };
  }

  private async requestSessionJob(path: string, body: unknown, idempotencyKey?: string): Promise<JobHandle> {
    const json = await this.requestJson<unknown>(path, {
      method: "POST",
      headers: {
        "idempotency-key": idempotencyKey ?? newIdempotencyKey(),
        prefer: "respond-async",
      },
      body: JSON.stringify(body),
    });
    return JobHandleSchema.parse(json);
  }

  private async *streamJobEvents(jobId: string, options: UiuxStreamOptions): AsyncGenerator<JobEvent> {
    const url = `${this.baseUrl}/v1/jobs/${encodeURIComponent(jobId)}/events`;
    const maxReconnects = options.maxReconnects ?? 3;
    let retryMs = options.reconnectDelayMs ?? 1000;
    let lastEventId = options.lastEventId;
    let failures = 0;
    let lastError: unknown;

    const retryOrThrow = async (error: unknown): Promise<void> => {
      if (options.signal?.aborted) throw options.signal.reason ?? error;
      failures += 1;
      lastError = error;
      if (failures > maxReconnects) throw error;
      await delay(retryMs, options.signal);
    };

    for (;;) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: "GET",
          headers: {
            accept: "text/event-stream",
            authorization: `Bearer ${this.apiKey}`,
            ...(lastEventId ? { "last-event-id": lastEventId } : {}),
          },
          ...(options.signal ? { signal: options.signal } : {}),
        });
      } catch (error) {
        await retryOrThrow(error);
        continue;
      }
      if (!response.ok || !response.body) {
        const error = createApiError(response, parsePayload(await response.text()), {
          code: response.status >= 500 ? "ERR_GW_INTERNAL" : "request_failed",
          error: "job_stream_failed",
          message: `Job event stream failed with HTTP ${response.status}.`,
          ownerModule: "IR",
          faultDomain: response.status >= 500 ? "internal" : "session",
        });
        if (response.status === 429 || response.status >= 500) {
          await retryOrThrow(error);
          continue;
        }
        throw error;
      }

      const messages = parseSseStream(response.body);
      for (;;) {
        let next: IteratorResult<SseMessage>;
        try {
          next = await messages.next();
        } catch (error) {
          await messages.return(undefined).catch(() => undefined);
          await retryOrThrow(error);
          break;
        }
        if (next.done) {
          // The server closed before a terminal event (restart, proxy timeout): resume.
          await retryOrThrow(
            lastError ?? new UiuxApiError(0, "job_stream_interrupted", "Job event stream ended before the job finished.", undefined, {
              ownerModule: "IR",
              faultDomain: "session",
              retryable: true,
            }),
          );
          break;
        }
        const message = next.value;
        if (message.retry !== undefined) retryMs = message.retry;
        const type = JobEventTypeSchema.safeParse(message.event);
        // Retry-only blocks and event types added by newer servers are skipped.
        if (!type.success || message.id === undefined) continue;
        const event = JobEventSchema.parse({ id: message.id, type: type.data, data: JSON.parse(message.data) });
        lastEventId = event.id;
        failures = 0;
        yield event;
        if (isTerminalJobEvent(event)) {
          await messages.return(undefined);
          return;
        }
      }
    }
  }

  private async waitForJob(jobId: string, options: UiuxWaitOptions): Promise<SessionGenerationResponse> {
    let terminal: JobEvent | undefined;
    try {
      for await (const event of this.streamJobEvents(jobId, options)) {
        options.onEvent?.(event);
        if (isTerminalJobEvent(event)) terminal = event;
      }
    } catch (streamError) {
      if (options.signal?.aborted) throw streamError;
      // SSE gave up (e.g. a buffering proxy): fall back to one poll of the job status.
      const status = await this.jobs.get(jobId).catch(() => undefined);
      if (status?.status === "succeeded" && status.result) return status.result;
      if (status?.status === "failed" && status.error) {
        throw jobFailureError(status.httpStatus ?? 500, status.error);
      }
      throw streamError;
    }
    if (terminal?.type === "job.completed") return terminal.data.result;
    if (terminal?.type === "job.failed") throw jobFailureError(terminal.data.httpStatus, terminal.data.error);
    throw new UiuxApiError(0, "job_stream_interrupted", "Job event stream ended before the job finished.");
  }

  private async requestSessionGeneration(
    path: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<SessionGenerationResponse> {
    const json = await this.requestJson<unknown>(path, {
      method: "POST",
      headers: {
        "idempotency-key": idempotencyKey ?? newIdempotencyKey(),
      },
      body: JSON.stringify(body),
    });
    return SessionGenerationResponseSchema.parse(json);
  }

  private async requestJson<T>(
    path: string,
    init?: RequestInit,
  ): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...(init?.headers ?? {}),
      },
    });

    const text = await res.text();
    const parsed = parsePayload(text);

    if (!res.ok) {
      throw createApiError(res, parsed, {
        code: res.status >= 500 ? "ERR_GW_INTERNAL" : "request_failed",
        error: res.status >= 500 ? "internal_error" : "request_failed",
        message: `Request failed with HTTP ${res.status}.`,
        ownerModule: "GW",
        faultDomain: res.status >= 500 ? "internal" : "request_validation",
        retryable: res.status === 429 || res.status >= 500,
      });
    }

    return parsed as T;
  }

  async getTaxonomy(namespace?: string): Promise<TaxonomyResponse> {
    const ns = encodeURIComponent(namespace ?? this.defaultNamespace);
    const json = await this.requestJson<unknown>(`/v1/taxonomy?namespace=${ns}`, {
      method: "GET",
    });
    return TaxonomyResponseSchema.parse(json);
  }

  async searchCapabilities(
    request: Omit<CapabilitySearchRequest, "namespace" | "limit" | "maxTokens"> & {
      namespace?: string;
      limit?: number;
      maxTokens?: number;
    },
  ): Promise<CapabilitySearchResponse> {
    const json = await this.requestJson<unknown>("/v1/capabilities/search", {
      method: "POST",
      body: JSON.stringify({
        namespace: request.namespace ?? this.defaultNamespace,
        query: request.query,
        limit: request.limit ?? 5,
        maxTokens: request.maxTokens ?? 2500,
        ...(request.filters ? { filters: request.filters } : {}),
        ...(request.preferredStack
          ? { preferredStack: request.preferredStack }
          : {}),
      }),
    });
    return CapabilitySearchResponseSchema.parse(json);
  }

  /**
   * Ask the cloud which host stack it would plan against. Pass the summary from
   * `collectHostContext()` (`@uiux-agent/sdk/host`); the same summary goes into
   * `generateUi({ hostStack })` and session generate requests.
   */
  async analyzeHostContext(summary: HostStackSummary): Promise<HostContextAnalyzeResponse> {
    const json = await this.requestJson<unknown>("/v1/contexts/analyze", {
      method: "POST",
      body: JSON.stringify(summary),
    });
    return HostContextAnalyzeResponseSchema.parse(json);
  }

  async getDesignTokens(options?: {
    namespace?: string;
    domain?: DesignTokenDomain;
  }): Promise<DesignTokenSystem | Record<string, unknown>> {
    const ns = encodeURIComponent(options?.namespace ?? this.defaultNamespace);
    const domainQuery = options?.domain
      ? `&domain=${encodeURIComponent(options.domain)}`
      : "";
    const json = await this.requestJson<Record<string, unknown>>(
      `/v1/tokens?namespace=${ns}${domainQuery}`,
      { method: "GET" },
    );
    if (options?.domain) {
      return json;
    }
    return DesignTokenSystemSchema.parse(json);
  }

  async generateUi(
    request: Omit<GenerateUiRequest, "namespace" | "deliveryMode"> & {
      namespace?: string;
      deliveryMode?: GenerateUiRequest["deliveryMode"];
    },
  ): Promise<GenerateUiResponse> {
    const json = await this.requestJson<unknown>("/v1/generate", {
      method: "POST",
      body: JSON.stringify({
        namespace: request.namespace ?? this.defaultNamespace,
        prompt: request.prompt,
        deliveryMode: request.deliveryMode ?? "hosted-bundle",
        ...(request.componentIds ? { componentIds: request.componentIds } : {}),
        ...(request.customizations
          ? { customizations: request.customizations }
          : {}),
        ...(request.targetTitle ? { targetTitle: request.targetTitle } : {}),
        ...(request.nodeOverrides ? { nodeOverrides: request.nodeOverrides } : {}),
        ...(request.hostStack ? { hostStack: request.hostStack } : {}),
      }),
    });
    return GenerateUiResponseSchema.parse(json);
  }

  async fetchPreviewHtml(previewUrl: string): Promise<string> {
    const url = previewUrl.startsWith("http")
      ? previewUrl
      : `${this.baseUrl}${previewUrl.startsWith("/") ? "" : "/"}${previewUrl}`;
    const res = await this.fetchImpl(url, { method: "GET" });
    const text = await res.text();
    if (!res.ok) {
      throw createApiError(res, parsePayload(text), {
        code: "ERR_PREV_FETCH_FAILED",
        error: "preview_fetch_failed",
        message: `Failed to fetch preview bundle (HTTP ${res.status})`,
        ownerModule: "PREV",
        faultDomain: "preview_delivery",
        retryable: res.status === 429 || res.status >= 500,
      });
    }
    return text;
  }
}
