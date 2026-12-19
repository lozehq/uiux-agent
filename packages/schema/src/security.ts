import { z } from "zod";

export const TenantPolicySchema = z.object({
  tenantId: z.string().min(1),
  apiKey: z.string().min(8),
  namespaces: z.array(z.string().min(1)).min(1),
  allowSpecializedExport: z.boolean().default(false),
  /**
   * Level-2 host-stack export may include the sanitized source of the mounted
   * mother components (redistributable licenses only). Off by default.
   */
  allowHostSourceExport: z.boolean().default(false),
  maxRequestsPerMinute: z.number().int().min(1).default(60),
  maxUniqueComponentsPerHour: z.number().int().min(5).default(30),
});
export type TenantPolicy = z.infer<typeof TenantPolicySchema>;

export const AuditEventSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  tenantId: z.string(),
  action: z.enum([
    "service.describe",
    "taxonomy.read",
    "capabilities.search",
    "tokens.read",
    "ui.generate",
    "preview.view",
    "admin.ingest",
    "guard.blocked",
  ]),
  namespace: z.string(),
  status: z.enum(["allowed", "blocked", "error"]),
  details: z.record(z.string(), z.unknown()),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const PreviewTicketPayloadSchema = z.object({
  artifactId: z.string().min(1),
  tenantId: z.string().min(1),
  exp: z.number().int().positive(),
});
export type PreviewTicketPayload = z.infer<typeof PreviewTicketPayloadSchema>;
