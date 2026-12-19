import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type {
  DesignTokenSystem,
  GenerateUiRequest,
  HostStackProfile,
  PublicComponentContract,
  UiBlueprint,
} from "@uiux-agent/schema";
import { UiBlueprintSchema } from "@uiux-agent/schema";
import { z } from "zod";
import { buildDesignBrief } from "../design-brief.js";
import { checkedInRun } from "../checked-in-run.js";
import { ComposerError } from "../errors.js";
import { drainToolRunner } from "../tool-loop.js";
import { planSections, promptTitle } from "./section-plan.js";
import { modelRequestPolicy } from "../model-request-policy.js";
import { modelUpstreamError } from "../model-errors.js";
import { preparePlanningContext } from "./planning-context.js";

/**
 * Compile-time Plane A boundary: this interface has no private-vault methods.
 * `usageExampleIds` answers only yes or no per component (does it ship an
 * author demo), never the demo itself. `mountableIds` likewise answers only
 * whether a component would mount natively on the host page with all its files.
 */
export interface PlaneAReadOnlyCatalog {
  searchCapabilities(query: string, limit: number): Promise<PublicComponentContract[]>;
  getPublicContractsByIds(ids: string[]): PublicComponentContract[];
  getDesignTokens(): DesignTokenSystem | null;
  usageExampleIds?(ids: string[]): Set<string>;
  mountableIds?(ids: string[]): Set<string>;
}

export interface PlanInput {
  request: GenerateUiRequest;
  catalog: PlaneAReadOnlyCatalog;
  /** Normalized host stack; when present it decides the target framework. */
  hostStack?: HostStackProfile;
}

export interface UiPlanner {
  plan(input: PlanInput): Promise<UiBlueprint>;
}

const LAYOUT_RULES: Array<{ archetype: UiBlueprint["layoutArchetype"]; pattern: RegExp }> = [
  { archetype: "dashboard", pattern: /dashboard|analytics|metrics|数据看板|驾驶舱/ },
  { archetype: "workspace", pattern: /workspace|studio|workbench|工作台|工作台/ },
  { archetype: "form-flow", pattern: /form|checkout|onboarding|表单|流程/ },
  { archetype: "catalog", pattern: /catalog|gallery|collection|目录|画廊/ },
  { archetype: "landing", pattern: /landing|pricing|marketing|homepage|website|launch page|落地页|产品页|首页|官网|发布页|宣传页/ },
];

/** Deterministic layout choice plus the keyword that decided it, for decision traces. */
export function explainLayout(prompt: string): { archetype: UiBlueprint["layoutArchetype"]; reason: string } {
  const value = prompt.toLowerCase();
  for (const rule of LAYOUT_RULES) {
    const match = rule.pattern.exec(value);
    if (match) {
      return { archetype: rule.archetype, reason: `Prompt contains "${match[0]}", which maps to the ${rule.archetype} layout (rules are checked in the order dashboard, workspace, form-flow, catalog, landing).` };
    }
  }
  return { archetype: "custom", reason: "No layout keyword (dashboard, workspace, form, catalog, landing and their Chinese terms) appears in the prompt, so the generic custom layout was used." };
}

function inferLayout(prompt: string): UiBlueprint["layoutArchetype"] {
  return explainLayout(prompt).archetype;
}

/** Deterministic page region for a contract plus the reason, for decision traces. */
export function explainRegion(
  contract: PublicComponentContract | undefined,
  index: number,
): { region: UiBlueprint["nodes"][number]["region"]; reason: string } {
  if (!contract) {
    return index === 0
      ? { region: "hero", reason: "Unknown asset in first position defaults to the hero region." }
      : { region: "main", reason: "Unknown asset defaults to the main region." };
  }
  const text = `${contract.category} ${contract.name} ${contract.displayName}`.toLowerCase();
  const rules: Array<[RegExp, UiBlueprint["nodes"][number]["region"]]> = [
    [/hero|banner/, "hero"],
    [/navigation|command|toolbar|menu/, "toolbar"],
    [/footer/, "footer"],
    [/sidebar/, "sidebar"],
    [/detail/, "detail"],
  ];
  for (const [pattern, region] of rules) {
    const match = pattern.exec(text);
    if (match) return { region, reason: `Category/name contains "${match[0]}", so it goes in the ${region} region.` };
  }
  return index === 0
    ? { region: "main", reason: "Top-ranked asset with no region keyword takes the main region." }
    : { region: "grid", reason: "Lower-ranked asset with no region keyword goes into the grid." };
}

function regionFor(contract: PublicComponentContract | undefined, index: number): UiBlueprint["nodes"][number]["region"] {
  return explainRegion(contract, index).region;
}

function titleFromId(id: string): string {
  return (id.split("/").pop() ?? id)
    .replaceAll(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function createNode(request: GenerateUiRequest): UiBlueprint["nodes"][number] {
  return {
    nodeId: "node-custom/primary",
    region: "main",
    strategy: "create",
    componentId: "custom/primary",
    title: request.targetTitle ?? "Custom Experience",
    summary: request.prompt.slice(0, 500),
    rationale: "No suitable public capability was selected, so synthesis will create a token-driven node.",
  };
}

function toNode(contract: PublicComponentContract | undefined, id: string, index: number, request: GenerateUiRequest): UiBlueprint["nodes"][number] {
  const override = request.nodeOverrides?.[id];
  const customized = Boolean(override && Object.keys(override).length > 0);
  return {
    nodeId: `node-${id}`,
    region: regionFor(contract, index),
    strategy: contract ? (customized ? "extend" : "reuse") : "create",
    componentId: contract?.id ?? id,
    title: override?.title ?? contract?.displayName ?? titleFromId(id),
    summary: override?.summary ?? contract?.summary ?? request.prompt.slice(0, 500),
    ...(override?.variant ? { variant: override.variant } : {}),
    ...(override?.instructions ? { instructions: override.instructions } : {}),
    rationale: contract
      ? `Selected from Plane A for ${contract.category} with quality score ${contract.qualityScore}.`
      : "The requested capability requires compatibility validation or a custom fallback.",
  };
}

export class DeterministicPlanner implements UiPlanner {
  async plan({ request, catalog, hostStack }: PlanInput): Promise<UiBlueprint> {
    const explicit = request.componentIds ?? [];
    const layoutArchetype = inferLayout(request.prompt);
    const title = request.targetTitle ?? promptTitle(request.prompt);
    let contracts: PublicComponentContract[];
    let nodes: UiBlueprint["nodes"];
    const sections = explicit.length > 0
      ? null
      : await planSections({ request, layout: layoutArchetype, catalog, title, ...(hostStack ? { hostStack } : {}) });
    if (sections) {
      // Spec 16: one mother component per page section, hero first.
      contracts = sections.contracts;
      nodes = sections.nodes;
    } else {
      contracts = explicit.length > 0
        ? catalog.getPublicContractsByIds(explicit)
        : await catalog.searchCapabilities(request.prompt, 3);
      const byId = new Map(contracts.map((contract) => [contract.id, contract]));
      const ids = explicit.length > 0 ? explicit : contracts.map((contract) => contract.id);
      nodes = ids.length > 0
        ? ids.map((id, index) => toNode(byId.get(id), id, index, request))
        : [createNode(request)];
    }
    const targetFramework = hostStack?.framework
      ?? contracts.find((contract) => contract.framework !== "html-css-js")?.framework
      ?? contracts[0]?.framework
      ?? "react-tsx";
    return UiBlueprintSchema.parse({
      blueprintVersion: "1.0",
      title,
      intentSummary: request.prompt.slice(0, 500),
      targetFramework,
      layoutArchetype,
      nodes,
    });
  }
}

const PLAN_SUBMIT_TOOL = "plan_submit_blueprint";

/** Field limits of UiBlueprintSchema, spelled out for the model (it gets no JSON Schema for the submit tool). */
const BLUEPRINT_FIELDS = `Blueprint fields: blueprintVersion "1.0"; title (1-120 characters); intentSummary (1-500 characters); targetFramework (react-tsx, vue-sfc or html-css-js; use hostStack.framework when hostStack is given); layoutArchetype (landing, dashboard, workspace, catalog, form-flow or custom); nodes: 1 to 8 nodes, each with a unique nodeId (node-<componentId>), region (header, hero, toolbar, main, grid, detail, sidebar or footer), strategy (reuse, extend or create), componentId, title (1-120 characters), summary (up to 500 characters), rationale (1-400 characters), and optionally variant (up to 60 characters) and instructions (up to 600 characters).`;

const PLANNER_PROMPT = `You are the Plane A UI/UX experience planner. You deliver the plan ONLY by calling ${PLAN_SUBMIT_TOOL} with the blueprint. Never write the blueprint, JSON or code in a text reply: text replies are discarded and the request fails. If the tool replies blueprint_error, fix the listed fields and call it again until it replies blueprint_ok. Keep any text you write to one short sentence.

You can inspect only sanitized public capability contracts and design tokens. Never request or emit source code, private file paths, vault metadata, or implementation internals.

Plan a cohesive product interface guided by designBrief:
- Establish clear visual hierarchy with one unmistakable focal region (hero or main), disciplined supporting regions (toolbar, grid, sidebar, detail, footer), and zero redundant filler widgets.
- Align title, intentSummary, node titles, and summaries with designBrief.copyLanguage, designBrief.surfaceMode, and designBrief.aestheticDirection.
- Plan a concise UiBlueprint with stable nodeId values (node-<componentId>), page regions, and reuse/extend/create routing. Use create only when no public capability fits.
- When hostStack is provided, prefer capabilities whose framework and style system match it and set targetFramework to hostStack.framework.
- Candidates and designTokens are already supplied. Plan from that evidence immediately; do not re-read it through tools.
- requestedComponentIds is an explicit selection: include those assets, do not search for replacements. Use create only for missing regions needed by the request.
- Without explicit selection, use the given supplementalSearchBudget only for a specific missing region. A search_stopped response ends discovery; submit with what you have.
- Give each node one short rationale sentence explaining fit. Do not write comparisons or repeat the brief. Submit promptly; the synthesis stage writes the actual page.

${BLUEPRINT_FIELDS}`;

const optionalText = (description: string) => z.unknown().optional().describe(description);

/**
 * The submit tool's input schema: every blueprint field is listed, so the model
 * sees the top-level shape, but nothing is required and nothing is checked here.
 * The fields are checked in run(), so a mistake comes back as a structured
 * blueprint_error instead of an SDK-level rejection the server never sees.
 */
const BlueprintSubmitInputSchema = z.looseObject({
  blueprintVersion: optionalText('Always "1.0".'),
  title: optionalText("Page title, 1-120 characters."),
  intentSummary: optionalText("What the page is for, 1-500 characters."),
  targetFramework: optionalText("react-tsx, vue-sfc or html-css-js; hostStack.framework when hostStack is given."),
  layoutArchetype: optionalText("landing, dashboard, workspace, catalog, form-flow or custom."),
  nodes: z.array(z.looseObject({
    nodeId: optionalText("node-<componentId>, unique."),
    region: optionalText("header, hero, toolbar, main, grid, detail, sidebar or footer."),
    strategy: optionalText("reuse, extend or create."),
    componentId: optionalText("The capability id."),
    title: optionalText("1-120 characters."),
    summary: optionalText("Up to 500 characters."),
    rationale: optionalText("1-400 characters."),
    variant: optionalText("Optional, up to 60 characters."),
    instructions: optionalText("Optional, up to 600 characters."),
  })).optional().describe("1 to 8 nodes."),
}).describe("Pass the blueprint fields themselves at the top level of the input; do not wrap them in another object or send them as a string.");

const BLUEPRINT_KEYS = ["blueprintVersion", "title", "intentSummary", "targetFramework", "layoutArchetype", "nodes"];

function looksLikeBlueprint(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "nodes" in value;
}

function parseJsonObject(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/**
 * The blueprint the model meant to submit. Some models wrap it in one extra
 * key (`{ "blueprint": { ... } }`) or send it as a JSON string; both are
 * unwrapped. Anything else is returned unchanged for validation.
 */
export function unwrapBlueprintCandidate(candidate: unknown): unknown {
  const value = parseJsonObject(candidate);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (BLUEPRINT_KEYS.some((key) => key in record)) return record;
  const keys = Object.keys(record);
  if (keys.length !== 1) return record;
  const inner = parseJsonObject(record[keys[0]!]);
  return looksLikeBlueprint(inner) ? inner : record;
}

export interface ClaudePlannerOptions {
  client?: Anthropic;
  model?: string;
  maxIterations?: number;
}

export class ClaudePlanner implements UiPlanner {
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly maxIterations: number;

  constructor(options: ClaudePlannerOptions = {}) {
    this.client = options.client ?? new Anthropic();
    this.model = options.model ?? "claude-opus-5-5";
    // Room for searches, a blueprint_error resubmission and two delivery nudges.
    this.maxIterations = options.maxIterations ?? 8;
  }

  async plan({ request, catalog, hostStack }: PlanInput): Promise<UiBlueprint> {
    let submitted: UiBlueprint | null = null;
    let submissionAttempts = 0;
    let validationIssues: Array<{ field: string; code: string }> = [];
    const submitBlueprint = async (raw: unknown): Promise<string> => {
      if (submitted) return JSON.stringify({ status: "blueprint_ok" });
      submissionAttempts += 1;
      const candidate = unwrapBlueprintCandidate(raw);
      const parsed = UiBlueprintSchema.safeParse(candidate);
      if (!parsed.success) {
        // Only schema-owned paths/codes leave PLAN. Never retain received values or model text.
        validationIssues = parsed.error.issues.slice(0, 20).map((issue) => ({ field: issue.path.join("."), code: issue.code }));
        const receivedKeys = typeof candidate === "object" && candidate !== null ? Object.keys(candidate) : [];
        const missingTop = BLUEPRINT_KEYS.filter((key) => !receivedKeys.includes(key));
        return JSON.stringify({
          status: "blueprint_error",
          issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
          receivedKeys,
          hint: `${missingTop.length > 0 ? `The input had top-level keys [${receivedKeys.join(", ")}] but is missing ${missingTop.join(", ")}: put the blueprint fields themselves at the top level of the input. ` : ""}Fix the listed fields and call ${PLAN_SUBMIT_TOOL} again in your next reply; a text reply ends the request. ${BLUEPRINT_FIELDS}`,
        });
      }
      submitted = parsed.data;
      return JSON.stringify({ status: "blueprint_ok" });
    };
    const context = await preparePlanningContext(request, catalog);
    const designBrief = buildDesignBrief(request, context.tokens);
    const searchTool = betaZodTool({
      name: "plan_search_capabilities",
      description: `Supplement the supplied public candidates for a missing region only. At most ${context.searchBudget} new searches; stop on search_stopped and submit. No source code is available.`,
      inputSchema: z.object({
        query: z.string().trim().min(2).max(500),
        limit: z.number().int().min(1).max(6).default(4),
      }),
      eager_input_streaming: true,
      run: async ({ query, limit }) => JSON.stringify(await context.search(query, limit)),
    });
    const tokensTool = betaZodTool({
      name: "plan_read_design_tokens",
      description: "Read the same public designTokens already supplied in the request; no additional information is available.",
      inputSchema: z.object({}),
      eager_input_streaming: true,
      run: async () => JSON.stringify(context.tokens ?? {}),
    });
    const submitTool = checkedInRun(betaZodTool({
      name: PLAN_SUBMIT_TOOL,
      description: `The only way to deliver the plan: submit the source-free UiBlueprint for compatibility solving. Text replies are discarded. Replies blueprint_ok, or blueprint_error with the fields to fix. ${BLUEPRINT_FIELDS}`,
      // Fields are checked in run(), so a mistake comes back as a structured blueprint_error the model can fix.
      inputSchema: BlueprintSubmitInputSchema,
      eager_input_streaming: true,
      run: submitBlueprint,
    }));

    const policy = modelRequestPolicy(this.model);
    const runner = this.client.beta.messages.toolRunner({
      model: this.model,
      max_tokens: 12000,
      max_iterations: Math.min(this.maxIterations, context.maxIterations),
      ...policy.params,
      system: PLANNER_PROMPT,
      tools: [...(context.explicit ? [] : [searchTool]), tokensTool, submitTool],
      messages: [{ role: "user", content: JSON.stringify({
        namespace: request.namespace,
        prompt: request.prompt,
        requestedComponentIds: request.componentIds ?? [],
        candidates: context.candidates,
        supplementalSearchBudget: context.searchBudget,
        designTokens: context.tokens,
        customizations: request.customizations ?? {},
        designBrief,
        nodeOverrides: request.nodeOverrides ?? {},
        targetTitle: request.targetTitle,
        ...(hostStack ? { hostStack: { framework: hostStack.framework, styleSystem: hostStack.styleSystem, metaFramework: hostStack.metaFramework } } : {}),
      }) }],
      stream: true,
    });
    const drained = await drainToolRunner(runner, {
      stopOnDelivery: true,
      forceFinalNudge: policy.forceFinalNudge,
      endTurnSubmission: { name: PLAN_SUBMIT_TOOL, run: submitBlueprint },
      pendingTool: () => (submitted ? null : PLAN_SUBMIT_TOOL),
      nudgeText: (tool) =>
        `You have not delivered the plan yet, and text replies are discarded. Call ${tool} now with the blueprint. If your reply above already contains it, transcribe it into the tool call unchanged; write no more text.`,
    }).catch((error: unknown) => {
      const upstream = modelUpstreamError(error, "PLAN", request.namespace);
      if (upstream) throw upstream;
      // SDK parse/transport errors may quote raw tool arguments. Do not propagate their text or cause.
      throw new ComposerError({
        code: "ERR_PLAN_MODEL_PROTOCOL", ownerModule: "PLAN", faultDomain: "planning", httpStatus: 502,
        message: "The Plane A model response could not be processed safely.",
        suggestedAction: "Check the model gateway connection and streamed tool-call JSON framing.",
        issues: [{ reason: "model_stream_error" }],
      });
    });
    if (!submitted) {
      throw new ComposerError({
        code: "ERR_PLAN_INVALID_BLUEPRINT",
        ownerModule: "PLAN",
        faultDomain: "planning",
        httpStatus: 500,
        message: "The Plane A planner did not submit a valid UI blueprint.",
        suggestedAction: validationIssues.length > 0
          ? "Inspect PLAN validation field paths and correct the blueprint submission."
          : drained.endTurnToolMismatch
            ? "Inspect the model gateway stop_reason and tool-use framing; submit one complete blueprint call."
            : "Inspect PLAN tool delivery and the model stop reason; the model did not submit a blueprint.",
        issues: [{
          reason: validationIssues.length > 0 ? "invalid_blueprint" : drained.endTurnToolMismatch ? "stop_reason_mismatch" : "missing_submission",
          stopReason: drained.stopReason,
          turns: drained.turns,
          submissionAttempts,
          endTurnToolMismatch: drained.endTurnToolMismatch,
          validationIssues,
        }],
      });
    }
    return submitted;
  }
}
