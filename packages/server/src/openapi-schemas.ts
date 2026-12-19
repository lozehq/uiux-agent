import {
  BootstrapResponseSchema, CapabilitySearchRequestSchema, CapabilitySearchResponseSchema,
  CreateDesignSessionRequestSchema, DesignSessionSchema, DesignTokenSystemSchema, DiagnosticEnvelopeSchema,
  DomainTokensResponseSchema, GenerateUiRequestSchema, GenerateUiResponseSchema,
  HostContextAnalyzeResponseSchema, HostStackSummarySchema, JobEventSchema, JobHandleSchema,
  JobStatusResponseSchema, ServiceIndexSchema, SessionGenerateRequestSchema,
  SessionGenerationResponseSchema, SessionPatchRequestSchema, TaxonomyResponseSchema,
} from "@uiux-agent/schema";
import { z } from "zod";

type JsonSchema = Record<string, any>;
const inputs = {
  CapabilitySearchRequest: CapabilitySearchRequestSchema,
  CreateDesignSessionRequest: CreateDesignSessionRequestSchema,
  GenerateUiRequest: GenerateUiRequestSchema,
  HostStackSummary: HostStackSummarySchema,
  SessionGenerateRequest: SessionGenerateRequestSchema,
  SessionPatchRequest: SessionPatchRequestSchema,
};
const outputs = {
  BootstrapResponse: BootstrapResponseSchema,
  CapabilitySearchResponse: CapabilitySearchResponseSchema,
  DesignSession: DesignSessionSchema,
  DesignTokenSystem: DesignTokenSystemSchema,
  DiagnosticEnvelope: DiagnosticEnvelopeSchema,
  DomainTokensResponse: DomainTokensResponseSchema,
  GenerateUiResponse: GenerateUiResponseSchema,
  HostContextAnalyzeResponse: HostContextAnalyzeResponseSchema,
  JobEvent: JobEventSchema,
  JobHandle: JobHandleSchema,
  JobStatusResponse: JobStatusResponseSchema,
  ServiceIndex: ServiceIndexSchema,
  SessionGenerationResponse: SessionGenerationResponseSchema,
  TaxonomyResponse: TaxonomyResponseSchema,
};

/** Explicit public allowlist: never scan all schema exports (which include vault and admin types). */
export function buildPublicSchemas(): Record<string, JsonSchema> {
  const schemas: Record<string, JsonSchema> = {};
  for (const [io, registry] of [["input", inputs], ["output", outputs]] as const) {
    for (const [name, schema] of Object.entries(registry)) {
      const json = z.toJSONSchema(schema, { target: "draft-2020-12", io }) as JsonSchema;
      delete json.$schema;
      schemas[name] = json;
    }
  }
  // Zod's custom refinements have no automatic JSON Schema representation.
  // Mirror only these public, existing invariants; runtime validation remains authoritative.
  for (const name of ["GenerateUiRequest", "SessionGenerateRequest"]) {
    schemas[name]!.properties.componentIds.uniqueItems = true;
    schemas[name]!.properties.hostStack = { $ref: "#/components/schemas/HostStackSummary" };
  }
  schemas.SessionPatchRequest!.properties.changes.minProperties = 1;
  const dependencies = schemas.HostStackSummary!.properties.dependencies;
  dependencies.maxProperties = 400;
  dependencies.propertyNames = {
    allOf: [dependencies.propertyNames ?? {}, { not: { pattern: "\\.\\." } }],
  };
  return schemas;
}
