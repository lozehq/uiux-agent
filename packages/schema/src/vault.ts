import { z } from "zod";
import {
  ComponentFrameworkSchema,
  ComponentTierSchema,
  CustomizableDimensionSchema,
  MotionProfileSchema,
  PublicComponentContractSchema,
  StyleSystemSchema,
} from "./contracts.js";

export const SourceFileSchema = z.object({
  relativePath: z.string().min(1),
  language: z.enum(["tsx", "ts", "jsx", "js", "vue", "html", "css", "scss", "json"]),
  role: z.enum(["entry", "style", "helper", "types", "demo"]),
  content: z.string(),
});
export type SourceFile = z.infer<typeof SourceFileSchema>;

/**
 * Folder of a vault record's library foundation sheets: the stylesheet a
 * style library installs once for all its components (design tokens on
 * `:root`). Ingest copies it into each component that reads its tokens; the
 * composer scopes it to that component's mount root instead of `:root`.
 */
export const LIBRARY_THEME_DIR = "_library-theme";

export const ComponentProvenanceSchema = z.object({
  originType: z.enum(["open-source-curated", "adapted", "proprietary"]),
  sourceRepo: z.string().optional(),
  license: z.string().optional(),
  /** Upstream license text with its copyright lines, kept for export notices. */
  licenseText: z.string().max(40_000).optional(),
  upstreamUrl: z.string().optional(),
  notes: z.string().optional(),
});
export type ComponentProvenance = z.infer<typeof ComponentProvenanceSchema>;

export const ExtensionGuideSchema = z.object({
  safeMutationPoints: z.array(z.string()),
  invariants: z.array(z.string()),
  compositionTips: z.array(z.string()),
  stateHooks: z.array(z.string()),
});
export type ExtensionGuide = z.infer<typeof ExtensionGuideSchema>;

export const ComponentExampleSchema = z.object({
  title: z.string(),
  code: z.string(),
});
export type ComponentExample = z.infer<typeof ComponentExampleSchema>;

/**
 * Plane B (SERVER-ONLY) Private Component Vault Record.
 *
 * SECURITY INVARIANT: Never return this object or any subset of `sourceFiles`
 * on public capability/retrieval endpoints. Only readable inside the trusted
 * cloud composer process.
 */
export const PrivateComponentVaultSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().min(1).default("default"),
  contentHash: z.string().min(1),
  entryFile: z.string().min(1),
  exports: z.array(z.string()),
  sourceFiles: z.array(SourceFileSchema).min(1),
  internalDeps: z.array(z.string()),
  externalDeps: z.record(z.string(), z.string()),
  extensionGuide: ExtensionGuideSchema,
  examples: z.array(ComponentExampleSchema),
  provenance: ComponentProvenanceSchema,
  updatedAt: z.string(),
});
export type PrivateComponentVaultRecord = z.infer<typeof PrivateComponentVaultSchema>;

/**
 * Shared internal helper / utility file stored in the private vault
 * (e.g., `lib/cn.ts`, shared motion hooks) so dependency closures compile cleanly.
 */
export const PrivateSharedModuleSchema = z.object({
  namespace: z.string().min(1).default("default"),
  relativePath: z.string().min(1),
  contentHash: z.string().min(1),
  language: z.enum(["tsx", "ts", "jsx", "js", "css", "scss"]),
  content: z.string(),
  internalDeps: z.array(z.string()),
  updatedAt: z.string(),
});
export type PrivateSharedModule = z.infer<typeof PrivateSharedModuleSchema>;

/**
 * Structured output schema used by Claude Opus 5.5 during automated ingestion
 * to enrich raw AST-extracted component metadata with UI/UX semantics and
 * safe extension guidance.
 */
export const ComponentEnrichmentSchema = z.object({
  displayName: z.string(),
  tier: ComponentTierSchema,
  category: z.string(),
  summary: z.string(),
  useCases: z.array(z.string()),
  antiPatterns: z.array(z.string()),
  visualTags: z.array(z.string()),
  interactionPrimitives: z.array(z.string()),
  motionProfile: MotionProfileSchema,
  customizableDimensions: z.array(CustomizableDimensionSchema),
  variants: z.array(z.string()),
  extensionGuide: ExtensionGuideSchema,
  qualityScore: z.number().min(0).max(100),
});
export type ComponentEnrichment = z.infer<typeof ComponentEnrichmentSchema>;

/**
 * Optional human-authored sidecar file (`*.uiux.json`) placed next to a component.
 * Human overrides always take precedence over automated LLM inference.
 */
export const SidecarMetadataSchema = z.object({
  id: z.string().optional(),
  displayName: z.string().optional(),
  version: z.string().optional(),
  tier: ComponentTierSchema.optional(),
  category: z.string().optional(),
  framework: ComponentFrameworkSchema.optional(),
  styleSystem: StyleSystemSchema.optional(),
  summary: z.string().optional(),
  useCases: z.array(z.string()).optional(),
  antiPatterns: z.array(z.string()).optional(),
  visualTags: z.array(z.string()).optional(),
  interactionPrimitives: z.array(z.string()).optional(),
  motionProfile: MotionProfileSchema.optional(),
  customizableDimensions: z.array(CustomizableDimensionSchema).optional(),
  variants: z.array(z.string()).optional(),
  extensionGuide: ExtensionGuideSchema.optional(),
  examples: z.array(ComponentExampleSchema).optional(),
  provenance: ComponentProvenanceSchema.optional(),
  qualityScore: z.number().min(0).max(100).optional(),
});
export type SidecarMetadata = z.infer<typeof SidecarMetadataSchema>;

/**
 * Complete dual-plane asset bundle produced by ingestion before splitting into
 * Plane A (public) and Plane B (private vault).
 */
export const DualPlaneComponentAssetSchema = z.object({
  publicContract: PublicComponentContractSchema,
  privateVault: PrivateComponentVaultSchema,
  embeddingText: z.string(),
  embeddingVector: z.array(z.number()).optional(),
});
export type DualPlaneComponentAsset = z.infer<typeof DualPlaneComponentAssetSchema>;
