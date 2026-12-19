import { randomUUID } from "node:crypto";
import type { DiagnosticEnvelope, OwnerModule } from "@uiux-agent/schema";
import type { Context, MiddlewareHandler } from "hono";

export type DiagnosticStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502 | 503;
export type DiagnosticResponseOptions = Omit<DiagnosticEnvelope, "traceId"> & {
  status: DiagnosticStatus;
};

/** Accept only a small, header-safe trace ID alphabet to prevent log/header injection. */
export function resolveTraceId(candidate?: string | null): string {
  const normalized = candidate?.trim() ?? "";
  if (/^[a-zA-Z0-9._-]{4,64}$/.test(normalized)) {
    return normalized;
  }
  return `trc_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function getTraceId(c: Context): string {
  const current = c.get("traceId");
  return resolveTraceId(
    typeof current === "string" ? current : c.req.header("x-trace-id"),
  );
}

function safeInternalReason(error: unknown): string {
  const name = error instanceof Error ? error.name : "UnknownError";
  const message = error instanceof Error ? error.message : String(error);
  const sanitized = message
    .replace(/(?:[A-Za-z]:\\|\/)[^\s"'`]+/g, "[path]")
    .replace(/(api[_-]?key|admin[_-]?key|authorization|token|secret)(\s*[:=]\s*|\s+)[^\s,;]+/gi, "$1$2[redacted]")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 500);
  return `${name}: ${sanitized}`;
}

/** Keep an operationally useful, trace-linked reason inside server logs only. */
export function reportInternalError(
  c: Context,
  ownerModule: OwnerModule,
  error: unknown,
): void {
  console.error(`[${getTraceId(c)}] ${ownerModule} ${safeInternalReason(error)}`);
}

export const traceIdMiddleware: MiddlewareHandler = async (c, next) => {
  const traceId = resolveTraceId(c.req.header("x-trace-id"));
  c.set("traceId", traceId);
  c.header("x-trace-id", traceId);
  await next();
  c.res.headers.set("x-trace-id", traceId);
};

/** Build the single public error shape used by every gateway/module error branch. */
export function jsonDiagnostic(
  c: Context,
  options: DiagnosticResponseOptions,
): Response {
  const { status, ...details } = options;
  const traceId = getTraceId(c);
  const body = { ...details, traceId } satisfies DiagnosticEnvelope;
  c.header("x-trace-id", traceId);
  return c.json(body, status);
}
