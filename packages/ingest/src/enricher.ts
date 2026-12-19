import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  type ComponentEnrichment,
  ComponentEnrichmentSchema,
  type SidecarMetadata,
} from "@uiux-agent/schema";
import type { AstExtractionResult } from "./ast-parser.js";

export interface EnrichComponentInput {
  id: string;
  ast: AstExtractionResult;
  sourceCode: string;
  companionCss?: string;
  sidecar?: SidecarMetadata;
}

export interface ComponentEnricher {
  readonly mode: "claude" | "heuristic";
  enrich(input: EnrichComponentInput): Promise<ComponentEnrichment>;
}

const FROZEN_ENRICHMENT_SYSTEM_PROMPT = `You are a Principal UI/UX Design Systems Architect indexing high-craft components for a private cloud registry.

Your job is to inspect a component's deterministic AST extraction and source code, and emit a structured semantic & interaction profile that lets a downstream Cloud UI Composer Agent reuse, restyle, and extend the component without breaking its layout, accessibility, or animation invariants.

Guidelines:
1. Write crisp, concrete bilingual (Chinese + English key terms) summaries so both Chinese and English design queries match accurately.
2. Focus visualTags on aesthetic and structural qualities (e.g., "glassmorphism", "bento-grid", "ambient-glow", "editorial", "tactile-surface").
3. Focus interactionPrimitives on actual behavioral capabilities present in the code (e.g., "pointer-spotlight", "keyboard-roving-focus", "spring-morph", "fuzzy-command-search", "drag-reorder", "optimistic-inline-create").
4. Write actionable extensionGuide entries: list exact safeMutationPoints (CSS vars, layout slots, animation timings, item renderers) and invariants (structural rules, keyboard traps, reduced-motion hooks) that must not be broken during customization.
5. Score qualityScore (0-100) honestly based on visual craft, interactivity richness, accessibility, and token/customizability cleanliness.`;

/**
 * Deterministic offline enricher combining AST facts + human sidecar overrides.
 * Used for zero-cost local ingestion, CI, and deterministic tests.
 */
export class HeuristicComponentEnricher implements ComponentEnricher {
  readonly mode = "heuristic" as const;

  async enrich(input: EnrichComponentInput): Promise<ComponentEnrichment> {
    const { ast, sidecar } = input;
    const displayName =
      sidecar?.displayName ??
      ast.componentName.replace(/([a-z])([A-Z])/g, "$1 $2");

    const interactionPrimitives = Array.from(
      new Set([
        ...ast.detectedInteractions,
        ...(sidecar?.interactionPrimitives ?? []),
      ]),
    );

    const visualTags = Array.from(
      new Set([
        ast.styleSystem,
        ast.motionProfile.intensity,
        ...(sidecar?.visualTags ?? []),
      ]),
    );

    const customizableDimensions =
      sidecar?.customizableDimensions ??
      [
        ...(ast.designTokenRefs.length > 0
          ? [
              {
                key: "themeTokens",
                label: "Design Tokens",
                type: "color" as const,
                description: `Supports CSS variables: ${ast.designTokenRefs.slice(0, 6).join(", ")}`,
              },
            ]
          : []),
        ...(ast.variants.length > 0
          ? [
              {
                key: "variant",
                label: "Visual Variant",
                type: "variant" as const,
                options: ast.variants,
                description: "Switch between predefined visual/layout variants.",
              },
            ]
          : []),
      ];

    return ComponentEnrichmentSchema.parse({
      displayName,
      tier: sidecar?.tier ?? (ast.propsContract.length >= 4 ? "block" : "composite"),
      category: sidecar?.category ?? "general-ui",
      summary:
        sidecar?.summary ??
        `${displayName} (${ast.framework}, ${ast.styleSystem}) component with ${ast.propsContract.length} typed props and ${interactionPrimitives.length} interaction primitives.`,
      useCases: sidecar?.useCases ?? [`Custom ${displayName} section or interactive module`],
      antiPatterns:
        sidecar?.antiPatterns ?? [
          "Avoid hardcoding static inline dimensions that break responsive layouts",
        ],
      visualTags,
      interactionPrimitives,
      motionProfile: sidecar?.motionProfile ?? ast.motionProfile,
      customizableDimensions,
      variants: Array.from(new Set([...ast.variants, ...(sidecar?.variants ?? [])])),
      extensionGuide: sidecar?.extensionGuide ?? {
        safeMutationPoints: [
          "Override CSS custom properties to match brand palette and surface elevation",
          "Extend item rendering and labels via typed props",
        ],
        invariants: [
          "Preserve semantic ARIA attributes and keyboard focus handling",
          "Respect prefers-reduced-motion when customizing animations",
        ],
        compositionTips: [
          "Pair with consistent spacing and surface tokens from the namespace design system",
        ],
        stateHooks: ast.events,
      },
      qualityScore: sidecar?.qualityScore ?? 82,
    });
  }
}

export interface ClaudeEnricherOptions {
  client?: Anthropic;
  model?: string;
}

/**
 * Claude Opus 5.5 structured enricher using adaptive thinking, prompt caching
 * on the frozen taxonomy instructions, structured Zod output (`betaZodOutputFormat`),
 * and server-side refusal fallback (`fallbacks: "default"`).
 */
export class ClaudeComponentEnricher implements ComponentEnricher {
  readonly mode = "claude" as const;
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly fallbackHeuristic = new HeuristicComponentEnricher();

  constructor(options: ClaudeEnricherOptions = {}) {
    this.client = options.client ?? new Anthropic();
    this.model = options.model ?? "claude-opus-5-5";
  }

  async enrich(input: EnrichComponentInput): Promise<ComponentEnrichment> {
    const userPayload = [
      `Component ID: ${input.id}`,
      `Framework: ${input.ast.framework} | Style System: ${input.ast.styleSystem}`,
      `Exports: ${input.ast.exports.join(", ")}`,
      `Detected Props: ${JSON.stringify(input.ast.propsContract)}`,
      `Detected Events: ${input.ast.events.join(", ")}`,
      `Detected CSS Tokens: ${input.ast.designTokenRefs.join(", ")}`,
      `Detected Interaction Signals: ${input.ast.detectedInteractions.join(", ")}`,
      input.sidecar
        ? `Human Sidecar Hints (authoritative where present): ${JSON.stringify(input.sidecar)}`
        : "",
      `\n--- ENTRY SOURCE ---\n${input.sourceCode}`,
      input.companionCss ? `\n--- COMPANION CSS ---\n${input.companionCss}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        system: [
          {
            type: "text",
            text: FROZEN_ENRICHMENT_SYSTEM_PROMPT,
            cache_control: { type: "ephemeral" },
          },
        ],
        output_config: {
          effort: "medium",
          format: betaZodOutputFormat(ComponentEnrichmentSchema),
        },
        messages: [
          {
            role: "user",
            content: userPayload,
          },
        ],
      });

      if (response.stop_reason === "refusal" || !response.parsed_output) {
        return this.fallbackHeuristic.enrich(input);
      }

      const llmResult = response.parsed_output;
      // Human sidecar metadata always wins over LLM inference where explicitly specified
      return mergeSidecarOverrides(llmResult, input.sidecar);
    } catch (error) {
      if (error instanceof Anthropic.NotFoundError) {
        throw new Error(`Configured Claude model "${this.model}" is unavailable: ${error.message}`);
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new Error(`Claude API rate limited during ingestion: ${error.message}`);
      }
      if (error instanceof Anthropic.APIConnectionError) {
        throw new Error(`Network failure reaching Claude API: ${error.message}`);
      }
      if (error instanceof Anthropic.APIError) {
        throw new Error(`Claude API error (${error.status}): ${error.message}`);
      }
      throw error;
    }
  }
}

export function mergeSidecarOverrides(
  base: ComponentEnrichment,
  sidecar?: SidecarMetadata,
): ComponentEnrichment {
  if (!sidecar) return base;
  return ComponentEnrichmentSchema.parse({
    displayName: sidecar.displayName ?? base.displayName,
    tier: sidecar.tier ?? base.tier,
    category: sidecar.category ?? base.category,
    summary: sidecar.summary ?? base.summary,
    useCases: sidecar.useCases ?? base.useCases,
    antiPatterns: sidecar.antiPatterns ?? base.antiPatterns,
    visualTags: sidecar.visualTags ?? base.visualTags,
    interactionPrimitives:
      sidecar.interactionPrimitives ?? base.interactionPrimitives,
    motionProfile: sidecar.motionProfile ?? base.motionProfile,
    customizableDimensions:
      sidecar.customizableDimensions ?? base.customizableDimensions,
    variants: sidecar.variants ?? base.variants,
    extensionGuide: sidecar.extensionGuide ?? base.extensionGuide,
    qualityScore: sidecar.qualityScore ?? base.qualityScore,
  });
}
