import Anthropic from "@anthropic-ai/sdk";
import { ComposerError } from "./errors.js";

const NETWORK_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
]);
const TRANSIENT_TYPES = new Set(["api_error", "overloaded_error", "rate_limit_error", "timeout_error"]);
const REJECTED_TYPES = new Set(["authentication_error", "permission_error", "invalid_request_error", "not_found_error", "request_too_large", "billing_error"]);

/** Only fixed transport codes may leave the cause chain, never messages, URLs or provider bodies. */
function transportCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current = error;
  for (let depth = 0; depth < 6 && current && typeof current === "object" && !seen.has(current); depth++) {
    seen.add(current);
    const entry = current as { code?: unknown; cause?: unknown };
    if (typeof entry.code === "string" && NETWORK_CODES.has(entry.code)) return entry.code;
    current = entry.cause;
  }
  return undefined;
}

/** Classify upstream failures without mistaking them for a generated-blueprint validation failure. */
export function modelUpstreamError(error: unknown, owner: "PLAN" | "SYNTH", namespace?: string): ComposerError | undefined {
  if (error instanceof ComposerError) return error;
  const code = transportCode(error);
  // SDK clients supplied by callers may use the CJS build while composer uses ESM.
  // Match the SDK's stable error shape/name as well as class identity, never its message.
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const name = typeof record.name === "string" ? record.name : "";
  const sdkShape = "status" in record && "headers" in record && "requestID" in record && "apiMessage" in record;
  const upstreamStatus = error instanceof Anthropic.APIError || sdkShape ? record.status : undefined;
  const raw = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : {};
  const nested = raw.error && typeof raw.error === "object" ? raw.error as Record<string, unknown> : raw;
  const reportedType = record.type ?? nested.type;
  const upstreamType = sdkShape && typeof reportedType === "string" && (TRANSIENT_TYPES.has(reportedType) || REJECTED_TYPES.has(reportedType))
    ? reportedType : undefined;
  let kind: "UNAVAILABLE" | "REJECTED" | "PROTOCOL";
  let reason: string;
  let retryable = false;
  if (error instanceof Anthropic.APIUserAbortError || (sdkShape && name === "APIUserAbortError")) {
    kind = "UNAVAILABLE"; reason = "request_cancelled";
  } else if (error instanceof Anthropic.APIConnectionTimeoutError || (sdkShape && name === "APIConnectionTimeoutError") || code?.includes("TIMEOUT") || code === "ETIMEDOUT") {
    kind = "UNAVAILABLE"; reason = "request_timeout"; retryable = true;
  } else if (error instanceof Anthropic.APIConnectionError || (sdkShape && name === "APIConnectionError") || code) {
    kind = "UNAVAILABLE"; reason = "connection_failed"; retryable = true;
  } else if (typeof upstreamStatus === "number" && upstreamStatus >= 400 && upstreamStatus <= 599) {
    if (upstreamStatus === 408 || upstreamStatus === 429 || upstreamStatus >= 500) {
      kind = "UNAVAILABLE"; reason = "upstream_unavailable"; retryable = true;
    } else {
      kind = "REJECTED";
      reason = upstreamStatus === 401 || upstreamStatus === 403 ? "upstream_authentication" : "upstream_request_rejected";
    }
  } else if (upstreamType) {
    kind = TRANSIENT_TYPES.has(upstreamType) ? "UNAVAILABLE" : "REJECTED";
    retryable = kind === "UNAVAILABLE";
    reason = retryable ? "upstream_unavailable" : "upstream_request_rejected";
  } else if (error instanceof SyntaxError || name === "SyntaxError" || error instanceof Anthropic.AnthropicError || name === "AnthropicError" || sdkShape) {
    kind = "PROTOCOL"; reason = "model_stream_error";
  } else {
    return undefined;
  }
  return new ComposerError({
    code: `ERR_${owner}_MODEL_${kind}`,
    ownerModule: owner, faultDomain: owner === "PLAN" ? "planning" : "synthesis",
    httpStatus: kind === "UNAVAILABLE" ? 503 : 502,
    message: reason === "request_cancelled" ? "The model request was cancelled."
      : kind === "UNAVAILABLE" ? "The upstream model service is unavailable or did not respond in time."
      : kind === "REJECTED" ? "The upstream model service rejected the request."
      : "The model response could not be processed safely.",
    retryable,
    ...(namespace ? { targetRef: { namespace } } : {}),
    suggestedAction: reason === "request_cancelled" ? "Start a new operation only if generation is still wanted."
      : kind === "UNAVAILABLE" ? "Check the configured model gateway is running and reachable; retry the same logical operation with backoff."
      : kind === "REJECTED" ? "Check server model credentials and UIUX_MODEL against the gateway's supported model routes; do not replace the tenant API key."
      : "Inspect the model gateway's streamed tool-call framing and protocol compatibility.",
    issues: [{ reason, ...(code ? { transportCode: code } : {}),
      ...(kind === "PROTOCOL" ? { errorType: ["SyntaxError", "APIError", "AnthropicError"].includes(name) ? name : "ModelResponseError" } : {}),
      ...(upstreamType ? { upstreamType } : {}),
      ...(typeof upstreamStatus === "number" && upstreamStatus >= 400 && upstreamStatus <= 599 ? { upstreamStatus } : {}) }],
  });
}
