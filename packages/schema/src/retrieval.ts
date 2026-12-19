import { z } from "zod";
import {
  ComponentFrameworkSchema,
  ComponentTierSchema,
  PublicComponentContractSchema,
  StyleSystemSchema,
} from "./contracts.js";

export const MAX_CAPABILITY_SEARCH_LIMIT = 8;

export const CapabilitySearchFiltersSchema = z.object({
  tier: ComponentTierSchema.optional(),
  category: z.string().optional(),
  framework: ComponentFrameworkSchema.optional(),
  styleSystem: StyleSystemSchema.optional(),
  interactionPrimitives: z.array(z.string()).optional(),
  visualTags: z.array(z.string()).optional(),
  minQualityScore: z.number().min(0).max(100).optional(),
});
export type CapabilitySearchFilters = z.infer<typeof CapabilitySearchFiltersSchema>;

export const PreferredStackSchema = z.object({
  framework: ComponentFrameworkSchema.optional(),
  styleSystem: StyleSystemSchema.optional(),
  allowedExternalPackages: z.array(z.string()).optional(),
});
export type PreferredStack = z.infer<typeof PreferredStackSchema>;

export const CapabilitySearchRequestSchema = z.object({
  namespace: z.string().min(1).default("default"),
  query: z
    .string()
    .trim()
    .min(2, "Query must describe a concrete UI/UX intent (at least 2 characters)")
    .max(500, "Query exceeds 500 characters"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_CAPABILITY_SEARCH_LIMIT)
    .default(5),
  maxTokens: z.number().int().min(300).max(12_000).default(2_500),
  filters: CapabilitySearchFiltersSchema.optional(),
  preferredStack: PreferredStackSchema.optional(),
});
export type CapabilitySearchRequest = z.infer<typeof CapabilitySearchRequestSchema>;

/**
 * L1 Capability Card returned to external Agents.
 * Derived strictly from PublicComponentContract — never carries source code.
 */
export const CapabilityCardSchema = z.object({
  contract: PublicComponentContractSchema,
  score: z.number(),
  matchReasons: z.array(z.string()),
});
export type CapabilityCard = z.infer<typeof CapabilityCardSchema>;

export const CapabilitySearchResponseSchema = z.object({
  namespace: z.string(),
  query: z.string(),
  cards: z.array(CapabilityCardSchema),
  truncatedByTokenBudget: z.boolean(),
  estimatedTokens: z.number().int().nonnegative(),
  latencyMs: z.number().nonnegative(),
});
export type CapabilitySearchResponse = z.infer<typeof CapabilitySearchResponseSchema>;
