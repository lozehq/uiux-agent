import { z } from "zod";

export const ComponentFrameworkSchema = z.enum([
  "react-tsx",
  "vue-sfc",
  "html-css-js",
  "web-component",
]);
export type ComponentFramework = z.infer<typeof ComponentFrameworkSchema>;

export const StyleSystemSchema = z.enum([
  "tailwind",
  "css-modules",
  "vanilla-css",
  "scss",
  "inline-tokens",
]);
export type StyleSystem = z.infer<typeof StyleSystemSchema>;

export const ComponentTierSchema = z.enum([
  "primitive",
  "composite",
  "block",
  "template",
]);
export type ComponentTier = z.infer<typeof ComponentTierSchema>;

export const PropContractSchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean(),
  defaultValue: z.string().optional(),
  description: z.string().optional(),
});
export type PropContract = z.infer<typeof PropContractSchema>;

export const SlotContractSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  accepts: z.string().optional(),
});
export type SlotContract = z.infer<typeof SlotContractSchema>;

export const CustomizableDimensionSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum([
    "color",
    "layout",
    "motion",
    "density",
    "variant",
    "content",
    "interaction",
  ]),
  options: z.array(z.string()).optional(),
  description: z.string(),
});
export type CustomizableDimension = z.infer<typeof CustomizableDimensionSchema>;

export const MotionProfileSchema = z.object({
  library: z.enum(["css", "framer-motion", "motion", "gsap", "webgl", "none"]),
  intensity: z.enum(["subtle", "expressive", "kinetic"]),
  supportsReducedMotion: z.boolean(),
  notes: z.string().optional(),
});
export type MotionProfile = z.infer<typeof MotionProfileSchema>;

/**
 * Plane A (Client-Facing) Public Component Contract.
 *
 * SECURITY INVARIANT: This schema MUST NEVER contain source files, raw code,
 * internal helper paths, or proprietary extension internals. `.strict()` ensures
 * accidental vault properties are rejected during serialization.
 */
export const PublicComponentContractSchema = z
  .object({
    id: z.string().min(1),
    namespace: z.string().min(1).default("default"),
    name: z.string().min(1),
    displayName: z.string().min(1),
    version: z.string().default("1.0.0"),
    tier: ComponentTierSchema,
    category: z.string().min(1),
    framework: ComponentFrameworkSchema,
    styleSystem: StyleSystemSchema,
    summary: z.string().min(1),
    useCases: z.array(z.string()),
    antiPatterns: z.array(z.string()),
    visualTags: z.array(z.string()),
    interactionPrimitives: z.array(z.string()),
    motionProfile: MotionProfileSchema,
    propsContract: z.array(PropContractSchema),
    events: z.array(z.string()),
    slots: z.array(SlotContractSchema),
    customizableDimensions: z.array(CustomizableDimensionSchema),
    variants: z.array(z.string()),
    designTokenRefs: z.array(z.string()),
    externalPackageNames: z.array(z.string()),
    qualityScore: z.number().min(0).max(100),
    updatedAt: z.string(),
  })
  .strict();
export type PublicComponentContract = z.infer<typeof PublicComponentContractSchema>;

export const DesignTokenEntrySchema = z.object({
  value: z.string(),
  cssVar: z.string().optional(),
  description: z.string().optional(),
});
export type DesignTokenEntry = z.infer<typeof DesignTokenEntrySchema>;

export const DesignTokenDomainSchema = z.enum([
  "color",
  "typography",
  "spacing",
  "radius",
  "shadow",
  "motion",
]);
export type DesignTokenDomain = z.infer<typeof DesignTokenDomainSchema>;

export const DesignTokenSystemSchema = z.object({
  namespace: z.string().default("default"),
  version: z.string().default("1.0.0"),
  cssRootVariables: z.record(z.string(), z.string()).default({}),
  domains: z.record(
    DesignTokenDomainSchema,
    z.record(z.string(), DesignTokenEntrySchema),
  ),
  updatedAt: z.string(),
});
export type DesignTokenSystem = z.infer<typeof DesignTokenSystemSchema>;

export const TaxonomyResponseSchema = z.object({
  namespace: z.string(),
  totalCapabilities: z.number().int().nonnegative(),
  categories: z.array(
    z.object({
      name: z.string(),
      count: z.number().int().nonnegative(),
    }),
  ),
  tiers: z.record(z.string(), z.number().int().nonnegative()),
  frameworks: z.record(z.string(), z.number().int().nonnegative()),
  interactionPrimitives: z.array(z.string()),
  visualTags: z.array(z.string()),
  tokenDomains: z.array(DesignTokenDomainSchema),
});
export type TaxonomyResponse = z.infer<typeof TaxonomyResponseSchema>;

/**
 * Strips any unknown/vault fields and validates strict PublicComponentContract compliance.
 */
export function projectPublicContract(
  input: PublicComponentContract,
): PublicComponentContract {
  return PublicComponentContractSchema.parse({
    id: input.id,
    namespace: input.namespace,
    name: input.name,
    displayName: input.displayName,
    version: input.version,
    tier: input.tier,
    category: input.category,
    framework: input.framework,
    styleSystem: input.styleSystem,
    summary: input.summary,
    useCases: input.useCases,
    antiPatterns: input.antiPatterns,
    visualTags: input.visualTags,
    interactionPrimitives: input.interactionPrimitives,
    motionProfile: input.motionProfile,
    propsContract: input.propsContract,
    events: input.events,
    slots: input.slots,
    customizableDimensions: input.customizableDimensions,
    variants: input.variants,
    designTokenRefs: input.designTokenRefs,
    externalPackageNames: input.externalPackageNames,
    qualityScore: input.qualityScore,
    updatedAt: input.updatedAt,
  });
}
