import { z } from "zod";
import {
  GenerationCompatibilitySummarySchema,
  GenerationPlanSummarySchema,
} from "./blueprint.js";
import { ComponentFrameworkSchema, StyleSystemSchema } from "./contracts.js";
import { HostPackageNameSchema, HostStackSummarySchema } from "./host-stack.js";

export const DeliveryModeSchema = z.enum([
  /**
   * Level 1 (Recommended, Default): Cloud compiles & minifies the synthesized UI
   * into a self-contained hosted preview bundle with a signed short-lived URL.
   * Zero mother-component source code leaves the server.
   */
  "hosted-bundle",
  /**
   * Level 2 (Gated by tenant policy): Cloud strips unused variants, internal
   * comments, and vault metadata, returning only specialized page-level code
   * stamped with tenant attribution watermark.
   */
  "specialized-export",
]);
export type DeliveryMode = z.infer<typeof DeliveryModeSchema>;

export const UiCustomizationOptionsSchema = z.object({
  brandColors: z
    .object({
      primary: z.string().optional(),
      accent: z.string().optional(),
      surface: z.string().optional(),
    })
    .optional(),
  tone: z.string().max(120).optional(),
  layoutPreference: z.string().max(200).optional(),
  motionIntensity: z.enum(["subtle", "expressive", "kinetic"]).optional(),
  extraInteractions: z.array(z.string().max(160)).max(10).optional(),
  copyLanguage: z.string().max(40).optional(),
});
export type UiCustomizationOptions = z.infer<typeof UiCustomizationOptionsSchema>;

export const NodeOverrideSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  summary: z.string().trim().min(1).max(500).optional(),
  variant: z.string().trim().min(1).max(60).optional(),
  instructions: z.string().trim().min(1).max(600).optional(),
});
export type NodeOverride = z.infer<typeof NodeOverrideSchema>;

export const UniqueComponentIdsSchema = z
  .array(z.string().min(1))
  .max(6)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "componentIds must be unique so each UI IR node has a stable identity.",
  });

export const GenerateUiRequestBaseSchema = z.object({
  namespace: z.string().min(1).default("default"),
  prompt: z.string().trim().min(5).max(4000),
  componentIds: UniqueComponentIdsSchema.optional().describe("Explicit capability IDs. With hostStack and a non-empty list, every selected component must compile natively; otherwise generation fails with ERR_SYNTH_NATIVE_REQUIRED instead of silently substituting generated UI."),
  customizations: UiCustomizationOptionsSchema.optional(),
  deliveryMode: DeliveryModeSchema.default("hosted-bundle"),
  targetTitle: z.string().max(120).optional(),
  nodeOverrides: z.record(z.string(), NodeOverrideSchema).optional(),
  /** Sanitized host project summary; drives framework choice and host-stack synthesis. */
  hostStack: HostStackSummarySchema.optional(),
});

export const GenerateUiRequestSchema = GenerateUiRequestBaseSchema;
export type GenerateUiRequest = z.infer<typeof GenerateUiRequestSchema>;

export const UsedCapabilitySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  adaptations: z.array(z.string()),
});
export type UsedCapabilitySummary = z.infer<typeof UsedCapabilitySummarySchema>;

/**
 * Internal structured synthesis output produced by the Cloud UI Composer Agent.
 * Produces runnable vanilla-DOM / ESM mount code + CSS that esbuild compiles
 * into a zero-dependency interactive runtime bundle (no unresolvable npm imports
 * in the hosted preview sandbox).
 */
export const SynthesizedUiOutputSchema = z.object({
  title: z.string(),
  designRationale: z.string(),
  usedCapabilities: z.array(UsedCapabilitySummarySchema),
  css: z.string(),
  /**
   * Self-contained TypeScript/JavaScript module exporting `mountApp(root: HTMLElement): void`
   * implementing the composed, customized, fully interactive UI derived from the
   * private vault components.
   */
  appModuleTs: z.string(),
  /**
   * Optional specialized React/TSX page representation when Level-2 export is requested.
   */
  specializedPageTsx: z.string().optional(),
});
export type SynthesizedUiOutput = z.infer<typeof SynthesizedUiOutputSchema>;

export const GenerationUsageSchema = z.object({
  model: z.string(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadInputTokens: z.number().int().nonnegative(),
  fallbackUsed: z.boolean(),
});
export type GenerationUsage = z.infer<typeof GenerationUsageSchema>;

/** Compiler-observed inclusion is not a claim that browser interactions were verified. */
export const GenerationRenderingSchema = z.object({
  target: z.literal("hosted-preview"),
  policy: z.enum(["required-native", "preserve-native", "best-effort", "generated"]),
  evidence: z.literal("compiled"),
  runtimeVerification: z.literal("not-performed"),
  nodes: z.array(z.object({
    nodeId: z.string(),
    componentId: z.string(),
    mode: z.enum(["native", "generated"]),
    selectionSource: z.enum(["caller-pinned", "planner", "previous-session"]).optional(),
    reason: z.enum(["planned-generation", "no-host-stack", "native-slot-absent", "native-preparation-unavailable"]).optional(),
  }).strict()),
}).strict();
export type GenerationRendering = z.infer<typeof GenerationRenderingSchema>;

/**
 * A path inside a Level-2 host export package: forward slashes only, no
 * absolute paths, drive letters, empty, "." or ".." segments.
 */
export function isSafeExportPath(path: string): boolean {
  if (path.length === 0 || path.length > 240) return false;
  if (path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  return path
    .split("/")
    .every((segment) => segment.length > 0 && segment !== "." && segment !== ".." && /^[A-Za-z0-9._@-]+$/.test(segment));
}

export const ExportPathSchema = z.string().refine(isSafeExportPath, {
  message: "Export paths must be package-relative with forward slashes.",
});

const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

/** One file of a Level-2 host export package (already sanitized and watermarked). */
export const HostExportFileSchema = z
  .object({
    path: ExportPathSchema,
    contents: z.string().max(1_000_000),
    sha256: Sha256Schema,
  })
  .strict();
export type HostExportFile = z.infer<typeof HostExportFileSchema>;

/** Server-generated manifest of a Level-2 host export package. */
export const HostExportManifestSchema = z
  .object({
    formatVersion: z.literal(1),
    watermarkId: z.string().regex(/^uiux-wm-[a-f0-9]{16}$/),
    framework: ComponentFrameworkSchema,
    styleSystem: StyleSystemSchema.optional(),
    /** Page file to import into the host project. */
    entry: ExportPathSchema,
    requiresTailwind: z.boolean(),
    /** npm packages the package imports, with the version range to install. */
    dependencies: z.record(HostPackageNameSchema, z.string().max(60)),
    /** Packages from `dependencies` the host stack summary did not list. */
    missingDependencies: z.array(HostPackageNameSchema).max(40),
    components: z
      .array(
        z
          .object({
            componentId: z.string().min(1).max(120),
            license: z.string().min(1).max(80),
            files: z.array(ExportPathSchema).max(80),
          })
          .strict(),
      )
      // One per blueprint node at most (BlueprintSchema allows 8 nodes).
      .max(8),
    files: z.array(z.object({ path: ExportPathSchema, sha256: Sha256Schema }).strict()).max(200),
  })
  .strict();
export type HostExportManifest = z.infer<typeof HostExportManifestSchema>;

export const GenerateUiResponseSchema = z.object({
  artifactId: z.string(),
  namespace: z.string(),
  deliveryMode: DeliveryModeSchema,
  title: z.string(),
  designRationale: z.string(),
  usedCapabilities: z.array(UsedCapabilitySummarySchema),
  previewUrl: z.string(),
  expiresAt: z.string(),
  bundleStats: z.object({
    htmlBytes: z.number().int().nonnegative(),
    jsBytes: z.number().int().nonnegative(),
    cssBytes: z.number().int().nonnegative(),
    minified: z.boolean(),
    format: z.literal("self-contained-html-iife"),
  }),
  specializedExport: z
    .object({
      watermarkId: z.string(),
      code: z.string(),
      css: z.string(),
      strippedVaultMetadata: z.literal(true),
      /** Host-stack export: every file of the package, sanitized and watermarked. */
      files: z.array(HostExportFileSchema).max(200).optional(),
      manifest: HostExportManifestSchema.optional(),
    })
    .optional(),
  usage: GenerationUsageSchema.optional(),
  plan: GenerationPlanSummarySchema.optional(),
  compatibility: GenerationCompatibilitySummarySchema.optional(),
  rendering: GenerationRenderingSchema.optional(),
});
export type GenerateUiResponse = z.infer<typeof GenerateUiResponseSchema>;
