import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  CapabilitySearchFiltersSchema,
  DeliveryModeSchema,
  DesignTokenDomainSchema,
  HostStackSummarySchema,
  MAX_CAPABILITY_SEARCH_LIMIT,
  NodeOverrideSchema,
  SessionPatchChangesSchema,
  UiCustomizationOptionsSchema,
  UniqueComponentIdsSchema,
} from "@uiux-agent/schema";
import { z } from "zod";
import type { UiuxCloudClient } from "./client.js";

/**
 * Returns a ready-to-plug set of `@anthropic-ai/sdk` betaZodTool definitions
 * that connect any external Claude Agent to the Cloud UI/UX Hub without ever
 * exposing raw component source code locally.
 */
export function createUiuxAgentTools(client: UiuxCloudClient) {
  const getTaxonomyTool = betaZodTool({
    name: "uiux_get_taxonomy",
    description:
      "Inspect the cloud UI component hub's L0 capability map (categories, interaction primitives, visual tags, and token domains).",
    inputSchema: z.object({
      namespace: z.string().optional().describe("Component library namespace"),
    }),
    eager_input_streaming: true,
    run: async ({ namespace }) => {
      const taxonomy = await client.getTaxonomy(namespace);
      return JSON.stringify(taxonomy);
    },
  });

  const searchCapabilitiesTool = betaZodTool({
    name: "uiux_search_capabilities",
    description:
      "Search cloud UI component capabilities by concrete design/interaction intent. Returns sanitized L1 capability contracts (props, variants, interaction traits, customizable dimensions — no raw source code).",
    inputSchema: z.object({
      query: z
        .string()
        .trim()
        .min(2)
        .max(500)
        .describe("Specific UI/UX intent, e.g. 'cursor spotlight bento feature grid'"),
      namespace: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(MAX_CAPABILITY_SEARCH_LIMIT).default(5),
      maxTokens: z.number().int().min(300).max(12_000).default(2_500),
      filters: CapabilitySearchFiltersSchema.optional(),
    }),
    eager_input_streaming: true,
    run: async (input) => {
      const res = await client.searchCapabilities(input);
      return JSON.stringify(res);
    },
  });

  const getDesignTokensTool = betaZodTool({
    name: "uiux_get_design_tokens",
    description:
      "Fetch the namespace's semantic Design Tokens (color, typography, spacing, radius, shadow, motion) so customizations stay visually cohesive.",
    inputSchema: z.object({
      namespace: z.string().optional(),
      domain: DesignTokenDomainSchema.optional(),
    }),
    eager_input_streaming: true,
    run: async (input) => {
      const tokens = await client.getDesignTokens(input);
      return JSON.stringify(tokens);
    },
  });

  const analyzeHostContextTool = betaZodTool({
    name: "uiux_analyze_host_context",
    description:
      "Tell the cloud hub which stack the host project uses (package names and version ranges from its package.json, no source code) and get back the normalized host stack profile it will plan and synthesize against. Pass the same summary as hostStack when generating.",
    inputSchema: HostStackSummarySchema,
    eager_input_streaming: true,
    run: async (summary) => {
      const result = await client.analyzeHostContext(summary);
      return JSON.stringify(result);
    },
  });

  const generateCustomUiTool = betaZodTool({
    name: "uiux_generate_custom_ui",
    description:
      "Send a custom UI/UX composition & extension brief to the cloud synthesis engine. The server accesses private vault components internally, synthesizes customized interactive UI, compiles it into a signed Level-1 hosted preview bundle, and returns the preview URL.",
    inputSchema: z.object({
      prompt: z
        .string()
        .trim()
        .min(5)
        .max(4000)
        .describe("Detailed description of the desired custom UI layout, visual tone, and interactive behaviors"),
      namespace: z.string().min(1).optional(),
      componentIds: UniqueComponentIdsSchema.optional().describe(
        "Selected unique capability IDs returned by uiux_search_capabilities. A non-empty list with hostStack requires native compilation of every selected component; failure is ERR_SYNTH_NATIVE_REQUIRED, not generated substitution.",
      ),
      customizations: UiCustomizationOptionsSchema.optional(),
      deliveryMode: DeliveryModeSchema.default("hosted-bundle"),
      targetTitle: z.string().max(120).optional(),
      nodeOverrides: z.record(z.string(), NodeOverrideSchema).optional(),
      hostStack: HostStackSummarySchema.optional().describe(
        "Host package summary (as sent to uiux_analyze_host_context). Explicit componentIds require native compilation; automatic selection remains best-effort. Inspect rendering and open the preview to verify runtime behavior.",
      ),
    }),
    eager_input_streaming: true,
    run: async (input) => {
      const result = await client.generateUi(input);
      return JSON.stringify(result);
    },
  });

  const createSessionTool = betaZodTool({
    name: "uiux_create_session",
    description:
      "Create a stateful UI/UX design session for multi-turn generation and targeted UI IR patching without exposing component source code.",
    inputSchema: z.object({
      namespace: z.string().min(1).optional().describe("Component library namespace"),
    }),
    eager_input_streaming: true,
    run: async ({ namespace }) => {
      const session = await client.sessions.create({ namespace });
      return JSON.stringify(session);
    },
  });

  const getSessionTool = betaZodTool({
    name: "uiux_get_session",
    description:
      "Inspect a stateful UI/UX design session's current revision, UI IR nodes, and latest hosted preview URL.",
    inputSchema: z.object({
      sessionId: z.string().min(1).describe("Design session ID returned by uiux_create_session"),
    }),
    eager_input_streaming: true,
    run: async ({ sessionId }) => {
      const session = await client.sessions.get(sessionId);
      return JSON.stringify(session);
    },
  });

  const sessionGenerateTool = betaZodTool({
    name: "uiux_session_generate",
    description:
      "Generate the initial revision (revision 1) for a stateful design session, returning structured UI IR nodes and a hosted preview URL.",
    inputSchema: z.object({
      sessionId: z.string().min(1).describe("Design session ID"),
      prompt: z
        .string()
        .trim()
        .min(5)
        .max(4000)
        .describe("Detailed UI/UX brief for the initial session generation"),
      componentIds: UniqueComponentIdsSchema.optional().describe(
        "Selected unique capability IDs returned by uiux_search_capabilities. A non-empty list with hostStack requires native compilation of every selected component; failure is ERR_SYNTH_NATIVE_REQUIRED, not generated substitution.",
      ),
      customizations: UiCustomizationOptionsSchema.optional(),
      deliveryMode: DeliveryModeSchema.default("hosted-bundle"),
      targetTitle: z.string().max(120).optional(),
      nodeOverrides: z.record(z.string(), NodeOverrideSchema).optional(),
      hostStack: HostStackSummarySchema.optional().describe(
        "Host package summary (as sent to uiux_analyze_host_context); later patches keep the same host stack",
      ),
      idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .optional()
        .describe("Optional idempotency key for safe retries"),
    }),
    eager_input_streaming: true,
    run: async ({ sessionId, idempotencyKey, ...request }) => {
      const result = await client.sessions.generate(
        sessionId,
        request,
        idempotencyKey ? { idempotencyKey } : undefined,
      );
      return JSON.stringify(result);
    },
  });

  const sessionPatchTool = betaZodTool({
    name: "uiux_session_patch",
    description:
      "Patch a specific UI IR node in an existing design session using optimistic locking (baseRevision) while preserving all untouched nodes.",
    inputSchema: z.object({
      sessionId: z.string().min(1).describe("Design session ID"),
      nodeId: z.string().min(1).describe("Target UI IR nodeId to patch"),
      baseRevision: z
        .number()
        .int()
        .nonnegative()
        .describe("Current session revision expected before applying this patch"),
      changes: SessionPatchChangesSchema.describe("Partial node updates (title, summary, variant, and/or instructions)"),
      idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .optional()
        .describe("Optional idempotency key for safe retries"),
    }),
    eager_input_streaming: true,
    run: async ({ sessionId, idempotencyKey, ...request }) => {
      const result = await client.sessions.patch(
        sessionId,
        request,
        idempotencyKey ? { idempotencyKey } : undefined,
      );
      return JSON.stringify(result);
    },
  });

  return [
    getTaxonomyTool,
    searchCapabilitiesTool,
    getDesignTokensTool,
    analyzeHostContextTool,
    generateCustomUiTool,
    createSessionTool,
    getSessionTool,
    sessionGenerateTool,
    sessionPatchTool,
  ] as const;
}
