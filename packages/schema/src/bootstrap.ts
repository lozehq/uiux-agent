import { z } from "zod";
import { DeliveryModeSchema } from "./generation.js";
import { DesignTokenDomainSchema, DesignTokenEntrySchema } from "./contracts.js";

/** Public connection metadata only. Never serialize a TenantPolicy into this response. */
export const ServiceIndexSchema = z.object({
  service: z.literal("uiux-agent-cloud"),
  apiVersion: z.literal("v1"),
  sdkRequired: z.literal(false),
  authentication: z.object({
    header: z.literal("Authorization"),
    scheme: z.literal("Bearer"),
    alternativeHeader: z.literal("x-api-key"),
    credential: z.literal("tenant-api-key"),
  }).strict(),
  links: z.object({
    bootstrap: z.literal("/v1/bootstrap"),
    openapi: z.literal("/openapi.json"),
    health: z.literal("/health"),
  }).strict(),
  instructions: z.array(z.string()).min(1),
}).strict();
export type ServiceIndex = z.infer<typeof ServiceIndexSchema>;

const StringMapSchema = z.record(z.string(), z.string());
/** Examples describe HTTP, not executable agent code. Schema refs resolve against links.openapi. */
export const PublicSkillStepSchema = z.object({
  id: z.string().min(1),
  operationId: z.string().min(1),
  method: z.enum(["GET", "POST"]),
  path: z.string().startsWith("/"),
  authentication: z.enum(["tenant-key", "signed-url"]),
  responseFormat: z.enum(["json", "html", "sse"]),
  inputSchemaRef: z.string().optional(),
  outputSchemaRefs: z.array(z.string()),
  request: z.object({
    headers: StringMapSchema,
    query: StringMapSchema.optional(),
    body: z.record(z.string(), z.unknown()).optional(),
  }).strict(),
  bindings: z.object({
    path: StringMapSchema,
    headers: StringMapSchema,
    body: StringMapSchema,
    url: z.string().optional(),
  }).strict(),
  resultBindings: StringMapSchema,
  successStatuses: z.array(z.number().int()).min(1),
  completion: z.object({
    pointer: z.string().startsWith("/"),
    successValues: z.array(z.string()).min(1),
    failureValues: z.array(z.string()).min(1),
  }).strict().optional(),
  guidance: z.string().min(1),
}).strict();
export type PublicSkillStep = z.infer<typeof PublicSkillStepSchema>;

export const PublicSkillSchema = z.object({
  id: z.enum(["discover_components", "generate_ui", "edit_ui", "inspect_result", "export_ui"]),
  title: z.string().min(1),
  whenToUse: z.string().min(1),
  authorized: z.boolean(),
  authorizationReason: z.string().optional(),
  prerequisites: z.array(z.string()),
  inputs: z.array(z.object({ name: z.string(), required: z.boolean(), description: z.string() }).strict()),
  steps: z.array(PublicSkillStepSchema),
  nextAction: z.string().min(1),
}).strict();
export type PublicSkill = z.infer<typeof PublicSkillSchema>;

export const BootstrapResponseSchema = ServiceIndexSchema.extend({
  composerMode: z.enum(["claude", "deterministic"]),
  namespaceAccess: z.object({
    allowed: z.array(z.string()).min(1),
    wildcard: z.boolean(),
    default: z.string().min(1),
  }).strict(),
  permissions: z.object({
    deliveryModes: z.array(DeliveryModeSchema).min(1),
    hostSourceExport: z.boolean(),
  }).strict(),
  limits: z.object({
    requestsPerMinute: z.number().int().positive(),
    uniqueComponentsPerHour: z.number().int().positive(),
    maxSearchResults: z.number().int().positive(),
    maxSelectedComponents: z.number().int().positive(),
  }).strict(),
  workflow: z.array(z.object({
    role: z.enum(["taxonomy", "search", "tokens", "analyze", "create", "generate", "status", "events", "preview", "patch", "session"]),
    operationId: z.string().regex(/^[A-Za-z][A-Za-z0-9]+$/),
    optional: z.boolean(),
    guidance: z.string(),
  }).strict()).min(1),
  conventions: z.object({
    idempotency: z.string(),
    async: z.string(),
    optimisticLock: z.string(),
    errors: z.string(),
    delivery: z.string(),
    quality: z.string(),
  }).strict(),
  /** Additive fields: newer clients can still read an older bootstrap response. */
  skills: z.array(PublicSkillSchema).optional(),
  quickstart: z.object({
    skillId: z.literal("generate_ui"),
    stepIds: z.array(z.string()).min(1),
    pollIntervalMs: z.number().int().positive(),
    instructions: z.array(z.string()).min(1),
  }).strict().optional(),
  readiness: z.object({
    api: z.literal("reachable"),
    generation: z.enum(["not_checked", "demo_only"]),
    explanation: z.string().min(1),
  }).strict().optional(),
}).strict();
export type BootstrapResponse = z.infer<typeof BootstrapResponseSchema>;

/** Existing GET /v1/tokens?domain=... response, now documented explicitly. */
export const DomainTokensResponseSchema = z.object({
  namespace: z.string(),
  version: z.string(),
  domain: DesignTokenDomainSchema,
  tokens: z.record(z.string(), DesignTokenEntrySchema),
  updatedAt: z.string(),
});
