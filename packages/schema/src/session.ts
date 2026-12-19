import { z } from "zod";
import { GenerateUiRequestBaseSchema, GenerateUiResponseSchema } from "./generation.js";
import {
  BlueprintRegionSchema,
  LayoutArchetypeSchema,
  NodeRoutingStrategySchema,
} from "./blueprint.js";
import { ComponentFrameworkSchema } from "./contracts.js";

export const CreateDesignSessionRequestSchema = z.object({
  namespace: z.string().min(1).default("default"),
});
export type CreateDesignSessionRequest = z.infer<typeof CreateDesignSessionRequestSchema>;

export const UiIrNodeSchema = z.object({
  nodeId: z.string().min(1),
  componentId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  region: BlueprintRegionSchema.optional(),
  strategy: NodeRoutingStrategySchema.optional(),
  variant: z.string().optional(),
  instructions: z.string().optional(),
});
export type UiIrNode = z.infer<typeof UiIrNodeSchema>;

export const UiIrSchema = z.object({
  layoutArchetype: LayoutArchetypeSchema.optional(),
  targetFramework: ComponentFrameworkSchema.optional(),
  nodes: z.array(UiIrNodeSchema),
});
export type UiIr = z.infer<typeof UiIrSchema>;

export const DesignSessionSchema = z.object({
  sessionId: z.string().min(1),
  namespace: z.string().min(1),
  revision: z.number().int().nonnegative(),
  uiIr: UiIrSchema,
  artifactId: z.string().optional(),
  previewUrl: z.string().optional(),
  expiresAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DesignSession = z.infer<typeof DesignSessionSchema>;

export const SessionGenerateRequestSchema = GenerateUiRequestBaseSchema.omit({
  namespace: true,
});
export type SessionGenerateRequest = z.infer<typeof SessionGenerateRequestSchema>;

export const SessionPatchChangesSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    summary: z.string().trim().min(1).max(500).optional(),
    variant: z.string().trim().min(1).max(60).optional(),
    instructions: z.string().trim().min(1).max(600).optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    message: "At least one supported node change must be provided.",
  });
export type SessionPatchChanges = z.infer<typeof SessionPatchChangesSchema>;

export const SessionPatchRequestSchema = z.object({
  nodeId: z.string().min(1),
  baseRevision: z.number().int().nonnegative(),
  changes: SessionPatchChangesSchema,
});
export type SessionPatchRequest = z.infer<typeof SessionPatchRequestSchema>;

export const SessionGenerationResponseSchema = z.object({
  sessionId: z.string().min(1),
  revision: z.number().int().positive(),
  uiIr: UiIrSchema,
  generation: GenerateUiResponseSchema,
});
export type SessionGenerationResponse = z.infer<typeof SessionGenerationResponseSchema>;
