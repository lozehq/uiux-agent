import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { SessionPatchChanges, SynthesizedUiOutput, UiBlueprint, UiIr } from "@uiux-agent/schema";
import { SynthesisDecisionLogSchema, SynthesizedUiOutputSchema } from "@uiux-agent/schema";
import { z } from "zod";
import { checkedInRun } from "../checked-in-run.js";
import {
  HOST_INTEGRITY_HINT,
  PATCH_SUBMIT_TOOL,
  PLAIN_INTEGRITY_HINT,
  SYNTH_SUBMIT_TOOL,
  SYNTH_WRITE_CSS_TOOL,
  SYNTH_WRITE_MODULE_TOOL,
} from "./claude-prompts.js";
import { throwPatchIntegrityError, type SubmitPipeline } from "./claude-submit.js";
import { NodePatchSubmissionSchema, applyNodePatchManifest } from "./node-patch.js";
import { validateBlueprintIntegrity, validatePatchIntegrity } from "./patch-guard.js";

/**
 * The model-facing delivery tools. Compact pages can submit CSS, module and metadata
 * in one call; larger pages may save drafts first. A session patch is one call.
 * Every submission runs the same SubmitPipeline chain.
 */

const SynthesisSubmissionSchema = SynthesizedUiOutputSchema.extend({
  css: z.string().optional().describe(`Include the full CSS for a single-call delivery, or omit to use the draft saved with ${SYNTH_WRITE_CSS_TOOL}. Empty values do not clear a saved draft.`),
  appModuleTs: z.string().optional().describe(`Include the full runnable module for a single-call delivery, or omit to use the draft saved with ${SYNTH_WRITE_MODULE_TOOL}. Empty values do not clear a saved draft.`),
  decisionLog: SynthesisDecisionLogSchema.optional(),
});

const NodePatchTraceSubmissionSchema = NodePatchSubmissionSchema.extend({
  decisionLog: SynthesisDecisionLogSchema.optional(),
});

function schemaFailure(pipeline: SubmitPipeline, tool: string, message: string, issues: Array<{ path: PropertyKey[]; message: string }>): string {
  pipeline.record(tool, "compile_error", message, {
    violations: issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
  });
  return JSON.stringify({ status: "compile_error", error: message, issues });
}

/** The two write tools: each saves one part of the page for the final submit. */
export function synthesisDraftTools(pipeline: SubmitPipeline) {
  const nextStep = () =>
    pipeline.drafts.css === undefined ? SYNTH_WRITE_CSS_TOOL : pipeline.drafts.appModuleTs === undefined ? SYNTH_WRITE_MODULE_TOOL : SYNTH_SUBMIT_TOOL;
  return [
    betaZodTool({
      name: SYNTH_WRITE_CSS_TOOL,
      description:
        "Step 1 of 3 to deliver the page: save the complete page CSS. Text replies are discarded, so this call is how the CSS is delivered. Calling it again replaces the saved CSS.",
      inputSchema: z.object({ css: z.string().describe("The complete page CSS.") }),
      eager_input_streaming: true,
      run: async ({ css }) => {
        pipeline.saveDraft(SYNTH_WRITE_CSS_TOOL, "css", css);
        return JSON.stringify({ status: "saved", part: "css", characters: css.length, next: nextStep() });
      },
    }),
    betaZodTool({
      name: SYNTH_WRITE_MODULE_TOOL,
      description:
        "Step 2 of 3 to deliver the page: save appModuleTs, the complete mountApp module. Text replies are discarded, so this call is how the module is delivered. Calling it again replaces the saved module.",
      inputSchema: z.object({ appModuleTs: z.string().describe("The complete mountApp module.") }),
      eager_input_streaming: true,
      run: async ({ appModuleTs }) => {
        pipeline.saveDraft(SYNTH_WRITE_MODULE_TOOL, "appModuleTs", appModuleTs);
        return JSON.stringify({ status: "saved", part: "appModuleTs", characters: appModuleTs.length, next: nextStep() });
      },
    }),
  ];
}

export function synthesisSubmitTool(pipeline: SubmitPipeline, blueprint: UiBlueprint) {
  const tool = SYNTH_SUBMIT_TOOL;
  // The schema is shown to the model, but the input is checked in run(), so a schema slip is traced and answered with its issues.
  return checkedInRun(betaZodTool({
    name: tool,
    description: `The only way to finish: submit title, designRationale and usedCapabilities, plus complete css and appModuleTs for single-call delivery (preferred for compact pages). Alternatively omit code already saved with ${SYNTH_WRITE_CSS_TOOL} and ${SYNTH_WRITE_MODULE_TOOL}. decisionLog is optional. The server checks and compiles the same final files either way and replies compiled_ok or errors to fix. Text replies are discarded.`,
    inputSchema: SynthesisSubmissionSchema,
    eager_input_streaming: true,
    run: async (candidate) => {
      const parsedWithLog = SynthesisSubmissionSchema.safeParse(candidate);
      if (!parsedWithLog.success) return schemaFailure(pipeline, tool, "Output schema validation failed.", parsedWithLog.error.issues);
      // The decision log is trace-only: it never becomes part of the output.
      const { decisionLog, css: inlineCss, appModuleTs: inlineModule, ...metadata } = parsedWithLog.data;
      // Final metadata often carries empty optional fields. Never let those erase an already saved part.
      // An intentional empty replacement still goes through the corresponding write tool.
      if (inlineCss !== undefined && (inlineCss.trim() || pipeline.drafts.css === undefined)) pipeline.drafts.css = inlineCss;
      if (inlineModule !== undefined && (inlineModule.trim() || pipeline.drafts.appModuleTs === undefined)) pipeline.drafts.appModuleTs = inlineModule;
      const { css, appModuleTs } = pipeline.drafts;
      if (css === undefined || appModuleTs === undefined) {
        const missing = [css === undefined ? SYNTH_WRITE_CSS_TOOL : null, appModuleTs === undefined ? SYNTH_WRITE_MODULE_TOOL : null].filter(Boolean);
        return schemaFailure(
          pipeline,
          tool,
          `Nothing to compile yet: call ${missing.join(" and ")} first, then call ${tool} again.`,
          missing.map((name) => ({ path: [name === SYNTH_WRITE_CSS_TOOL ? "css" : "appModuleTs"], message: `Not saved; call ${name}.` })),
        );
      }
      const parsed = { ...metadata, css, appModuleTs: pipeline.expandModule(appModuleTs) } as SynthesizedUiOutput;
      const normalized: SynthesizedUiOutput =
        parsed.specializedPageTsx !== undefined && !parsed.specializedPageTsx.trim()
          ? (() => {
              const { specializedPageTsx: _empty, ...rest } = parsed;
              return rest;
            })()
          : parsed;
      const integrity = validateBlueprintIntegrity({ blueprint, candidate: normalized });
      if (!integrity.valid) {
        pipeline.record(tool, "blueprint_integrity_error", "Output does not match the solved blueprint.", { violations: integrity.violations });
        return JSON.stringify({
          status: "blueprint_integrity_error",
          violations: integrity.violations,
          hint: pipeline.hostMode ? HOST_INTEGRITY_HINT : PLAIN_INTEGRITY_HINT,
        });
      }
      const hostReply = pipeline.checkHostSlots(tool, normalized.appModuleTs);
      if (hostReply) return hostReply;
      const finish = (candidate: SynthesizedUiOutput, label: string): Promise<string> | string => {
        const leak = pipeline.checkLeak(tool, candidate, "output");
        if ("reply" in leak) return leak.reply;
        return pipeline.compile(
          tool,
          candidate,
          decisionLog,
          leak.verdict,
          label,
          `Fix appModuleTs or css, save the fixed part again with ${SYNTH_WRITE_MODULE_TOOL} or ${SYNTH_WRITE_CSS_TOOL}, then call ${tool}.`,
        );
      };
      // Spec 17: if self-repair runs out on G-MOTHER, the pipeline may finish this submission with the violations removed.
      const motherReply = pipeline.checkMother(tool, normalized.css, normalized.appModuleTs,
        async (cleanedCss) => finish({ ...normalized, css: cleanedCss }, "Output with G-MOTHER violations removed"));
      if (motherReply) {
        // Small CSS-only corrections use the existing deterministic sanitizer before spending another model turn.
        // Large removals and markup/script problems remain model repairs; no gate is skipped.
        const repaired = await pipeline.salvage(0.1);
        if (repaired) return JSON.stringify({ status: "compiled_ok", htmlBytes: repaired.bundle.htmlBytes, repairedCss: true });
        return motherReply;
      }
      return finish(normalized, "Output");
    },
  }));
}

export interface NodePatchToolInput {
  namespace: string;
  targetNodeId: string;
  changes: SessionPatchChanges;
  previousUiIr: UiIr;
  previousOutput: SynthesizedUiOutput;
  requiresNodeTsx: boolean;
}

export function nodePatchSubmitTool(pipeline: SubmitPipeline, input: NodePatchToolInput) {
  const tool = PATCH_SUBMIT_TOOL;
  const { namespace, targetNodeId } = input;
  return checkedInRun(betaZodTool({
    name: tool,
    description:
      "The only way to deliver the patch: submit the single updated target node. The server splices it into the previous output, verifies non-target isolation, compiles the bundle, and replies compiled_ok or the errors to fix. Text replies are discarded.",
    inputSchema: NodePatchTraceSubmissionSchema,
    eager_input_streaming: true,
    run: async (rawSubmission) => {
      const parsedWithLog = NodePatchTraceSubmissionSchema.safeParse(rawSubmission);
      if (!parsedWithLog.success) return schemaFailure(pipeline, tool, "Node patch schema validation failed.", parsedWithLog.error.issues);
      const { decisionLog, ...parsedSubmission } = parsedWithLog.data;
      const submission = { ...parsedSubmission, nodeHtml: pipeline.expandNodeHtml(parsedSubmission.nodeHtml) };
      const applied = applyNodePatchManifest({
        previousUiIr: input.previousUiIr,
        previousOutput: input.previousOutput,
        targetNodeId,
        changes: input.changes,
        submission,
      });
      if (!applied.ok) {
        pipeline.failWith(() => throwPatchIntegrityError(namespace, targetNodeId, "The local patch could not preserve all non-target nodes and anchors."));
        pipeline.record(tool, "patch_integrity_error", "Patched node broke node isolation or anchors.", { violations: applied.violations });
        return JSON.stringify({
          status: "patch_integrity_error",
          violations: applied.violations,
          hint: `Return a single balanced HTML root element for "${targetNodeId}" carrying data-uiux-node="${targetNodeId}" with no other data-uiux-node anchors, reflecting the requested changes${input.requiresNodeTsx ? " (plus matching nodeTsx if HTML changed)" : ""}. If you include nodeCss, every selector must start with [data-uiux-node="${targetNodeId}"] (no global selectors, sibling combinators, :has(), CSS nesting, or other node anchors). Then resubmit via ${tool}.`,
        });
      }
      const hostReply = pipeline.checkHostSlots(tool, applied.candidate.appModuleTs);
      if (hostReply) return hostReply;
      const finish = (candidate: SynthesizedUiOutput, label: string): Promise<string> | string => {
        // Salvage can remove the only requested change, so validate the exact output being delivered.
        const integrity = validatePatchIntegrity({ previousUiIr: input.previousUiIr, previousOutput: input.previousOutput,
          requirePreviousOutput: true, targetNodeId, changes: input.changes, candidate });
        if (!integrity.valid) {
          pipeline.failWith(() => throwPatchIntegrityError(namespace, targetNodeId, "The final patch could not preserve node integrity."));
          pipeline.record(tool, "patch_integrity_error", "The final patch failed node integrity.", { violations: integrity.violations });
          return JSON.stringify({ status: "patch_integrity_error", violations: integrity.violations });
        }
        const leak = pipeline.checkLeak(tool, submission, "patch");
        if ("reply" in leak) return leak.reply;
        return pipeline.compile(tool, candidate, decisionLog, leak.verdict, label, `Fix the patched node markup or nodeCss and resubmit via ${tool}.`);
      };
      const motherReply = pipeline.checkMother(tool, applied.candidate.css, applied.candidate.appModuleTs,
        async (cleanedCss) => finish({ ...applied.candidate, css: cleanedCss }, "Patch with G-MOTHER violations removed"));
      if (motherReply) return motherReply;
      return finish(applied.candidate, "Patch");
    },
  }));
}
