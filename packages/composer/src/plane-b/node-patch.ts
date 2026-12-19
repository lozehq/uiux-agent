import type {
  SessionPatchChanges,
  SynthesizedUiOutput,
  UiIr,
  UsedCapabilitySummary,
} from "@uiux-agent/schema";
import { z } from "zod";
import { validatePatchIntegrity } from "./patch-guard.js";
import { upsertScopedNodeCss } from "./scoped-css.js";
import {
  replaceJsxNodeFragment,
  replaceStaticNodeFragment,
} from "./static-markup.js";

export const TargetCapabilityPatchSchema = z.object({
  name: z.string().trim().min(1).max(160),
  adaptations: z.array(z.string().trim().min(1).max(240)).max(12),
});

export const NodePatchSubmissionSchema = z.object({
  nodeId: z.string().trim().min(1),
  nodeHtml: z.string().trim().min(1),
  nodeTsx: z.string().optional(),
  nodeCss: z.string().optional(),
  designRationale: z.string().max(2000).optional(),
  targetCapability: TargetCapabilityPatchSchema.optional(),
});
export type NodePatchSubmission = z.infer<typeof NodePatchSubmissionSchema>;

export interface ApplyNodePatchInput {
  previousUiIr: UiIr;
  previousOutput: SynthesizedUiOutput;
  targetNodeId: string;
  changes?: SessionPatchChanges;
  submission: NodePatchSubmission;
}

export type ApplyNodePatchResult =
  | {
      ok: true;
      candidate: SynthesizedUiOutput;
    }
  | {
      ok: false;
      violations: string[];
    };

function mergeUsedCapabilities(
  previousUiIr: UiIr,
  previousCapabilities: UsedCapabilitySummary[],
  targetNodeId: string,
  targetComponentId: string,
  patch: NodePatchSubmission["targetCapability"],
): UsedCapabilitySummary[] {
  if (!patch) {
    return previousCapabilities.map((capability) => ({
      ...capability,
      adaptations: [...capability.adaptations],
    }));
  }
  const sharedWithNonTarget = previousUiIr.nodes.some(
    (node) => node.nodeId !== targetNodeId && node.componentId === targetComponentId,
  );
  if (sharedWithNonTarget) {
    return previousCapabilities.map((capability) => ({
      ...capability,
      adaptations: [...capability.adaptations],
    }));
  }
  return previousCapabilities.map((capability) =>
    capability.id === targetComponentId
      ? {
          id: capability.id,
          name: patch.name,
          adaptations: [...patch.adaptations],
        }
      : {
          ...capability,
          adaptations: [...capability.adaptations],
        },
  );
}

/**
 * Atomically splice a single target node patch into the previous synthesized output,
 * preserving shared CSS, surrounding executable JS, non-target DOM/JSX, and non-target
 * capability metadata verbatim, then independently verifying with validatePatchIntegrity.
 */
export function applyNodePatchManifest(input: ApplyNodePatchInput): ApplyNodePatchResult {
  const { previousUiIr, previousOutput, targetNodeId, changes, submission } = input;
  const violations: string[] = [];

  if (submission.nodeId !== targetNodeId) {
    violations.push(
      `Submission nodeId "${submission.nodeId}" does not match requested targetNodeId "${targetNodeId}".`,
    );
    return { ok: false, violations };
  }

  const targetNode = previousUiIr.nodes.find((node) => node.nodeId === targetNodeId);
  if (!targetNode) {
    violations.push(`Target node "${targetNodeId}" does not exist in the previous UI IR.`);
    return { ok: false, violations };
  }

  const htmlResult = replaceStaticNodeFragment(
    previousOutput.appModuleTs,
    targetNodeId,
    submission.nodeHtml,
  );
  if (!htmlResult.ok) {
    violations.push(htmlResult.error);
    return { ok: false, violations };
  }

  const htmlChanged = htmlResult.previousFragment !== htmlResult.nextFragment;

  const submittedNodeCss = submission.nodeCss?.trim() ? submission.nodeCss : undefined;
  let nextCss = previousOutput.css;
  if (submittedNodeCss !== undefined) {
    const cssResult = upsertScopedNodeCss(
      previousOutput.css,
      targetNodeId,
      submittedNodeCss,
    );
    if (!cssResult.ok) {
      violations.push(...cssResult.violations);
      return { ok: false, violations };
    }
    nextCss = cssResult.css;
  }

  const previousSpecializedPageTsx = previousOutput.specializedPageTsx?.trim()
    ? previousOutput.specializedPageTsx
    : undefined;
  const submittedNodeTsx = submission.nodeTsx?.trim() ? submission.nodeTsx : undefined;
  const submittedDesignRationale = submission.designRationale?.trim()
    ? submission.designRationale.trim()
    : undefined;

  let nextSpecializedPageTsx: string | undefined;
  if (previousSpecializedPageTsx !== undefined) {
    if (submittedNodeTsx) {
      const jsxResult = replaceJsxNodeFragment(
        previousSpecializedPageTsx,
        targetNodeId,
        submittedNodeTsx,
      );
      if (!jsxResult.ok) {
        violations.push(jsxResult.error);
        return { ok: false, violations };
      }
      nextSpecializedPageTsx = jsxResult.sourceText;
    } else if (!htmlChanged) {
      nextSpecializedPageTsx = previousSpecializedPageTsx;
    } else {
      violations.push(
        `Submission must include "nodeTsx" for "${targetNodeId}" because the previous output contains specializedPageTsx.`,
      );
      return { ok: false, violations };
    }
  }

  const candidate: SynthesizedUiOutput = {
    title: previousOutput.title,
    designRationale: submittedDesignRationale ?? previousOutput.designRationale,
    usedCapabilities: mergeUsedCapabilities(
      previousUiIr,
      previousOutput.usedCapabilities,
      targetNodeId,
      targetNode.componentId,
      submission.targetCapability,
    ),
    css: nextCss,
    appModuleTs: htmlResult.sourceText,
    ...(nextSpecializedPageTsx !== undefined
      ? { specializedPageTsx: nextSpecializedPageTsx }
      : {}),
  };

  const integrity = validatePatchIntegrity({
    previousUiIr,
    previousOutput,
    requirePreviousOutput: true,
    targetNodeId,
    changes,
    candidate,
  });
  if (!integrity.valid) {
    return { ok: false, violations: integrity.violations };
  }

  return { ok: true, candidate };
}
