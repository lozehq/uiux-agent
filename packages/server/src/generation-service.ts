import { randomUUID } from "node:crypto";
import {
  ComposerError,
  GenerationTraceRecorder,
  type GenerationTraceStore,
  PreviewArtifactStore,
  SpecializedExportSanitizationError,
  type UiComposerEngine,
  stripForSpecializedExport,
} from "@uiux-agent/composer";
import {
  AntiScrapingGuard,
  type DiscoveryService,
  HybridRetriever,
  PreviewTicketSigner,
  type RegistryStore,
} from "@uiux-agent/core";
import type {
  GenerateUiRequest,
  GenerateUiResponse,
  SynthesizedUiOutput,
  UiBlueprint,
  CompatibilityResolution,
  UiIr,
  SessionPatchChanges,
  TenantPolicy,
  TraceStep,
} from "@uiux-agent/schema";
import type { Context } from "hono";
import { jsonDiagnostic, reportInternalError } from "./diagnostics.js";
import { deliverHostExport } from "./host-export-delivery.js";

export interface GenerationServiceDeps {
  /** Injected into the composer (Layer 3); the gateway itself never reads it. */
  store: RegistryStore;
  /** Injected into the composer (Layer 3); the gateway itself never reads it. */
  retriever: HybridRetriever;
  /** Layer 3 DISC: the gateway's only path to registry lookups. */
  discovery: DiscoveryService;
  composer: UiComposerEngine;
  guard: AntiScrapingGuard;
  signer: PreviewTicketSigner;
  artifacts: PreviewArtifactStore;
  publicBaseUrl?: string;
  previewTtlMs: number;
  /** Internal decision-trace store; when set every generate/patch run is traced. */
  traces?: GenerationTraceStore;
}

export interface GenerationHooks {
  beforeArtifact?: (input: {
    artifactId: string;
    output: SynthesizedUiOutput;
    request: GenerateUiRequest;
    blueprint?: UiBlueprint;
    compatibility?: CompatibilityResolution;
  }) => Response | undefined;
  patch?: {
    targetNodeId: string;
    changes: SessionPatchChanges;
    previousUiIr: UiIr;
    previousOutput: SynthesizedUiOutput | null;
  };
  /** Live pipeline stage feed for async jobs (SSE). Receives stage names only. */
  onStage?: (stage: TraceStep["stage"]) => void;
  /** Skip namespace & rate-limit checks when the caller already enforced them synchronously. */
  accessChecked?: boolean;
}

export type GenerationResult =
  | { response: GenerateUiResponse; output: SynthesizedUiOutput }
  | Response;

/** Shared guarded synthesis and delivery path for both stateless and Session APIs. */
export async function generateUiForTenant(
  c: Context,
  tenant: TenantPolicy,
  req: GenerateUiRequest,
  deps: GenerationServiceDeps,
  hooks: GenerationHooks = {},
): Promise<GenerationResult> {
  if (!hooks.accessChecked) {
    const nsCheck = deps.guard.checkNamespace(tenant, req.namespace);
    if (!nsCheck.allowed) {
      return jsonDiagnostic(c, {
        status: nsCheck.statusCode ?? 403,
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        error: "forbidden",
        message: nsCheck.reason ?? "Namespace access is forbidden.",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
        retryable: false,
        targetRef: { namespace: req.namespace },
        suggestedAction: "Use an authorized namespace or request tenant access.",
      });
    }

    const rateCheck = deps.guard.checkRateLimit(tenant, req.namespace);
    if (!rateCheck.allowed) {
      return jsonDiagnostic(c, {
        status: rateCheck.statusCode ?? 429,
        code: "ERR_GW_RATE_LIMITED",
        error: "rate_limited",
        message: rateCheck.reason ?? "Rate limit exceeded.",
        ownerModule: "GW",
        faultDomain: "rate_limit",
        retryable: true,
        targetRef: { namespace: req.namespace },
        suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
      });
    }
  }

  if (req.deliveryMode === "specialized-export" && !tenant.allowSpecializedExport) {
    deps.guard.audit(tenant.tenantId, "guard.blocked", req.namespace, "blocked", {
      reason: "specialized_export_denied",
    });
    return jsonDiagnostic(c, {
      status: 403,
      code: "ERR_EXP_FORBIDDEN",
      error: "forbidden",
      message: 'Tenant is restricted to Level-1 "hosted-bundle" delivery. Specialized export is not enabled.',
      ownerModule: "EXP",
      faultDomain: "delivery_policy",
      retryable: false,
      targetRef: { namespace: req.namespace },
      suggestedAction: "Use hosted-bundle delivery or request Level-2 export permission.",
    });
  }

  const requestedExposure = deps.guard.recordAndCheckExposure(
    tenant,
    req.namespace,
    req.componentIds ?? [],
  );
  if (!requestedExposure.allowed) {
    return jsonDiagnostic(c, {
      status: requestedExposure.statusCode ?? 429,
      code: "ERR_GW_EXPOSURE_CAP",
      error: "enumeration_blocked",
      message: requestedExposure.reason ?? "Unique capability exposure limit exceeded.",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
      targetRef: { namespace: req.namespace },
      suggestedAction: "Reuse already exposed capabilities or request a higher exposure quota.",
    });
  }

  const isPatch = Boolean(hooks.patch && deps.composer.patchNode);
  // The recorder also drives live job progress; it is only saved when tracing is on.
  const trace = deps.traces || hooks.onStage
    ? new GenerationTraceRecorder({
        tenantId: tenant.tenantId,
        namespace: req.namespace,
        kind: isPatch ? "patch" : "generate",
        composerMode: deps.composer.mode,
        request: req,
        ...(isPatch && hooks.patch ? { patchTargetNodeId: hooks.patch.targetNodeId } : {}),
        ...(hooks.onStage ? { onStep: hooks.onStage } : {}),
      })
    : undefined;
  const saveTrace = (finished: ReturnType<GenerationTraceRecorder["snapshot"]> | undefined): void => {
    if (!finished || !deps.traces) return;
    try {
      deps.traces.save(finished);
    } catch (error) {
      reportInternalError(c, "SYNTH", error);
    }
  };
  const failTrace = (code: string, message: string): void => saveTrace(trace?.fail(code, message));

  // Level-2 host export with mother source: only for tenants with the separate flag.
  const hostSourceExport = req.deliveryMode === "specialized-export" && tenant.allowHostSourceExport === true;
  try {
    const composed = hooks.patch && deps.composer.patchNode
      ? await deps.composer.patchNode({
          request: req,
          store: deps.store,
          retriever: deps.retriever,
          ...hooks.patch,
          ...(trace ? { trace } : {}),
          ...(hostSourceExport ? { hostSourceExport: true } : {}),
        })
      : await deps.composer.compose({
          request: req,
          store: deps.store,
          retriever: deps.retriever,
          ...(trace ? { trace } : {}),
          ...(hostSourceExport ? { hostSourceExport: true } : {}),
        });

    const exposureCandidates = new Set(
      composed.output.usedCapabilities.map((capability) => capability.id),
    );
    for (const node of composed.blueprint?.nodes ?? []) {
      exposureCandidates.add(node.componentId);
    }
    for (const issue of composed.compatibility?.issues ?? []) {
      for (const id of issue.componentIds) exposureCandidates.add(id);
    }
    // The registry, not an ID prefix, distinguishes real assets from virtual create nodes.
    const exposedCapabilityIds = deps.discovery.filterKnownCapabilityIds(
      req.namespace,
      Array.from(exposureCandidates),
    );
    const actualExposure = deps.guard.recordAndCheckExposure(
      tenant,
      req.namespace,
      exposedCapabilityIds,
    );
    if (!actualExposure.allowed) {
      failTrace("ERR_GW_EXPOSURE_CAP", actualExposure.reason ?? "Unique capability exposure limit exceeded.");
      return jsonDiagnostic(c, {
        status: actualExposure.statusCode ?? 429,
        code: "ERR_GW_EXPOSURE_CAP",
        error: "enumeration_blocked",
        message: actualExposure.reason ?? "Unique capability exposure limit exceeded.",
        ownerModule: "GW",
        faultDomain: "anti_scraping",
        retryable: false,
        targetRef: { namespace: req.namespace },
        suggestedAction: "Reuse already exposed capabilities or request a higher exposure quota.",
      });
    }

    const artifactId = `art_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const hostExport = hostSourceExport && composed.hostExport
      ? await deliverHostExport(composed.hostExport, tenant.tenantId, artifactId, trace)
      : undefined;
    const specializedExport = hostExport
      ?? (req.deliveryMode === "specialized-export"
        ? stripForSpecializedExport(composed.output, tenant.tenantId, artifactId)
        : undefined);
    if (hooks.beforeArtifact) {
      const intercepted = hooks.beforeArtifact({
        artifactId,
        output: composed.output,
        request: req,
        ...(composed.blueprint ? { blueprint: composed.blueprint } : {}),
        ...(composed.compatibility ? { compatibility: composed.compatibility } : {}),
      });
      if (intercepted) {
        failTrace("ERR_INTERCEPTED", `Delivery stopped by the caller before storing the artifact (HTTP ${intercepted.status}).`);
        return intercepted;
      }
    }

    const stored = deps.artifacts.save({
      artifactId,
      tenantId: tenant.tenantId,
      namespace: req.namespace,
      title: composed.output.title,
      html: composed.bundle.html,
      ttlMs: deps.previewTtlMs,
    });

    const expSec = Math.floor(stored.expiresAt / 1000);
    const ticket = deps.signer.sign({
      artifactId,
      tenantId: tenant.tenantId,
      exp: expSec,
    });

    const base = deps.publicBaseUrl?.replace(/\/$/, "") ?? "";
    const previewUrl = `${base}/v1/previews/${artifactId}?ticket=${encodeURIComponent(ticket)}`;
    const response: GenerateUiResponse = {
      artifactId,
      namespace: req.namespace,
      deliveryMode: req.deliveryMode,
      title: composed.output.title,
      designRationale: composed.output.designRationale,
      usedCapabilities: composed.output.usedCapabilities,
      previewUrl,
      expiresAt: new Date(stored.expiresAt).toISOString(),
      bundleStats: {
        htmlBytes: composed.bundle.htmlBytes,
        jsBytes: composed.bundle.jsBytes,
        cssBytes: composed.bundle.cssBytes,
        minified: composed.bundle.minified,
        format: composed.bundle.format,
      },
      ...(specializedExport ? { specializedExport } : {}),
      ...(composed.usage ? { usage: composed.usage } : {}),
      ...(composed.rendering ? { rendering: composed.rendering } : {}),
      ...(composed.blueprint ? {
        plan: {
          layoutArchetype: composed.blueprint.layoutArchetype,
          targetFramework: composed.blueprint.targetFramework,
          nodes: composed.blueprint.nodes.map((node) => ({
            nodeId: node.nodeId,
            region: node.region,
            strategy: node.strategy,
            componentId: node.componentId,
            rationale: node.rationale,
          })),
        },
      } : {}),
      ...(composed.compatibility ? {
        compatibility: {
          compatible: composed.compatibility.compatible,
          warningsCount: composed.compatibility.issues.filter((issue) => issue.severity === "warning").length,
          replacedCount: composed.compatibility.replacedNodes.length,
          issues: composed.compatibility.issues,
        },
      } : {}),
    };

    deps.guard.audit(tenant.tenantId, "ui.generate", req.namespace, "allowed", {
      artifactId,
      deliveryMode: req.deliveryMode,
      usedCapabilityIds: composed.output.usedCapabilities.map((u) => u.id),
      htmlBytes: composed.bundle.htmlBytes,
      ...(specializedExport ? { watermarkId: specializedExport.watermarkId } : {}),
      ...(hostExport
        ? {
            exportFileCount: hostExport.files.length,
            exportedComponentIds: hostExport.manifest.components.map((component) => component.componentId),
          }
        : {}),
      ...(trace && deps.traces ? { traceId: trace.traceId } : {}),
    });
    saveTrace(trace?.succeed(artifactId));

    return { response, output: composed.output };
  } catch (error) {
    failTrace(
      error instanceof ComposerError ? error.code : error instanceof SpecializedExportSanitizationError ? "ERR_EXP_SANITIZE_FAILED" : "ERR_SYNTH_FAILED",
      error instanceof Error ? error.message : String(error),
    );
    if (error instanceof ComposerError) {
      reportInternalError(c, error.ownerModule, error);
      deps.guard.audit(tenant.tenantId, "ui.generate", req.namespace, "error", {
        code: error.code,
      });
      return jsonDiagnostic(c, {
        status: error.httpStatus,
        code: error.code,
        error: "composer_operation_failed",
        message: error.message,
        ownerModule: error.ownerModule,
        faultDomain: error.faultDomain,
        retryable: error.details.retryable ?? false,
        ...(error.targetRef ? { targetRef: error.targetRef } : {}),
        ...(error.suggestedAction ? { suggestedAction: error.suggestedAction } : {}),
        ...(error.details.issues ? { issues: error.details.issues } : {}),
      });
    }
    if (error instanceof SpecializedExportSanitizationError) {
      reportInternalError(c, "EXP", error);
      return jsonDiagnostic(c, {
        status: 500,
        code: "ERR_EXP_SANITIZE_FAILED",
        error: "export_sanitization_failed",
        message: "Specialized export was blocked because sanitization could not verify a clean result.",
        ownerModule: "EXP",
        faultDomain: "delivery_policy",
        retryable: false,
        targetRef: { namespace: req.namespace },
        suggestedAction: "Inspect the EXP sanitizer and regenerate without vault metadata.",
      });
    }
    reportInternalError(c, "SYNTH", error);
    deps.guard.audit(tenant.tenantId, "ui.generate", req.namespace, "error", {
      message: "UI synthesis failed.",
    });
    return jsonDiagnostic(c, {
      status: 500,
      code: "ERR_SYNTH_FAILED",
      error: "generation_failed",
      message: "UI synthesis failed. Retry the request or inspect the synthesis diagnostics.",
      ownerModule: "SYNTH",
      faultDomain: "synthesis",
      retryable: true,
      targetRef: { namespace: req.namespace },
      suggestedAction: "Retry with a valid generation request or inspect the SYNTH module.",
    });
  }
}
