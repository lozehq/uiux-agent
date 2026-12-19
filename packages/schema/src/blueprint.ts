import { z } from "zod";
import { ComponentFrameworkSchema } from "./contracts.js";

export const NodeRoutingStrategySchema = z.enum(["reuse", "extend", "create"]);
export type NodeRoutingStrategy = z.infer<typeof NodeRoutingStrategySchema>;

export const BlueprintRegionSchema = z.enum([
  "header",
  "hero",
  "toolbar",
  "main",
  "grid",
  "detail",
  "sidebar",
  "footer",
]);
export type BlueprintRegion = z.infer<typeof BlueprintRegionSchema>;

export const LayoutArchetypeSchema = z.enum([
  "landing",
  "dashboard",
  "workspace",
  "catalog",
  "form-flow",
  "custom",
]);
export type LayoutArchetype = z.infer<typeof LayoutArchetypeSchema>;

export const BlueprintNodeSchema = z.object({
  nodeId: z.string().min(1),
  region: BlueprintRegionSchema,
  strategy: NodeRoutingStrategySchema,
  componentId: z.string().min(1),
  title: z.string().min(1).max(120),
  summary: z.string().max(500),
  variant: z.string().trim().min(1).max(60).optional(),
  instructions: z.string().trim().min(1).max(600).optional(),
  rationale: z.string().min(1).max(400),
});
export type BlueprintNode = z.infer<typeof BlueprintNodeSchema>;

export const UiBlueprintSchema = z.object({
  blueprintVersion: z.literal("1.0").default("1.0"),
  title: z.string().min(1).max(120),
  intentSummary: z.string().min(1).max(500),
  targetFramework: ComponentFrameworkSchema,
  layoutArchetype: LayoutArchetypeSchema,
  // Spec 16: a landing page plans one node per section (up to 7, plus room for one more).
  nodes: z.array(BlueprintNodeSchema).min(1).max(8),
}).superRefine((blueprint, context) => {
  const nodeIds = new Set<string>();
  blueprint.nodes.forEach((node, index) => {
    if (nodeIds.has(node.nodeId)) {
      context.addIssue({
        code: "custom",
        path: ["nodes", index, "nodeId"],
        message: "Blueprint nodeId values must be unique for unambiguous local patches.",
      });
    }
    nodeIds.add(node.nodeId);
  });
});
export type UiBlueprint = z.infer<typeof UiBlueprintSchema>;

export const CompatibilityIssueCodeSchema = z.enum([
  "MISSING_ASSET",
  "FRAMEWORK_MISMATCH",
  "STYLE_CONFLICT",
  "MOTION_CONFLICT",
  "EXCEEDS_NODE_LIMIT",
  "HOST_STACK_MISMATCH",
]);
export type CompatibilityIssueCode = z.infer<typeof CompatibilityIssueCodeSchema>;

export const CompatibilityIssueSchema = z.object({
  severity: z.enum(["error", "warning"]),
  code: CompatibilityIssueCodeSchema,
  nodeIds: z.array(z.string()),
  componentIds: z.array(z.string()),
  message: z.string(),
  resolution: z.string().optional(),
});
export type CompatibilityIssue = z.infer<typeof CompatibilityIssueSchema>;

export const CompatibilityResolutionSchema = z.object({
  compatible: z.boolean(),
  targetFramework: ComponentFrameworkSchema,
  selectedComponentIds: z.array(z.string()),
  replacedNodes: z.array(z.object({
    nodeId: z.string(),
    fromComponentId: z.string(),
    toComponentId: z.string(),
    reason: z.string(),
  })),
  issues: z.array(CompatibilityIssueSchema),
});
export type CompatibilityResolution = z.infer<typeof CompatibilityResolutionSchema>;

export const GenerationPlanSummarySchema = z.object({
  layoutArchetype: LayoutArchetypeSchema,
  targetFramework: ComponentFrameworkSchema,
  nodes: z.array(BlueprintNodeSchema.pick({
    nodeId: true,
    region: true,
    strategy: true,
    componentId: true,
    rationale: true,
  })),
});
export type GenerationPlanSummary = z.infer<typeof GenerationPlanSummarySchema>;

export const GenerationCompatibilitySummarySchema = z.object({
  compatible: z.boolean(),
  warningsCount: z.number().int().nonnegative(),
  replacedCount: z.number().int().nonnegative(),
  issues: z.array(CompatibilityIssueSchema),
});
export type GenerationCompatibilitySummary = z.infer<typeof GenerationCompatibilitySummarySchema>;
