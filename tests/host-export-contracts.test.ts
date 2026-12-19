import {
  ComponentProvenanceSchema,
  DiagnosticCodeSchema,
  DiagnosticEnvelopeSchema,
  GenerateUiResponseSchema,
  HostExportFileSchema,
  HostExportManifestSchema,
  TenantPolicySchema,
  isSafeExportPath,
} from "@uiux-agent/schema";
import { describe, expect, it } from "vitest";

const SHA = "a".repeat(64);
const WM = "uiux-wm-0123456789abcdef";

const baseResponse = {
  artifactId: "art-1",
  namespace: "default",
  deliveryMode: "specialized-export" as const,
  title: "Page",
  designRationale: "why",
  usedCapabilities: [],
  previewUrl: "/preview/art-1?ticket=x",
  expiresAt: new Date().toISOString(),
  bundleStats: { htmlBytes: 1, jsBytes: 1, cssBytes: 1, minified: true, format: "self-contained-html-iife" as const },
};

const manifest = {
  formatVersion: 1 as const,
  watermarkId: WM,
  framework: "react-tsx" as const,
  styleSystem: "tailwind" as const,
  entry: "uiux-export/SynthesizedPage.tsx",
  requiresTailwind: true,
  dependencies: { react: "^19.0.0", motion: "^12.0.0" },
  missingDependencies: ["motion"],
  components: [{ componentId: "spotlight-bento", license: "MIT", files: ["uiux-export/components/spotlight-bento/SpotlightBento.tsx"] }],
  files: [{ path: "uiux-export/SynthesizedPage.tsx", sha256: SHA }],
};

describe("host export contracts", () => {
  it("keeps the old single-file specializedExport valid", () => {
    const parsed = GenerateUiResponseSchema.parse({
      ...baseResponse,
      specializedExport: { watermarkId: WM, code: "x", css: "", strippedVaultMetadata: true },
    });
    expect(parsed.specializedExport?.files).toBeUndefined();
    expect(parsed.specializedExport?.manifest).toBeUndefined();
  });

  it("accepts files and a manifest on specializedExport", () => {
    const parsed = GenerateUiResponseSchema.parse({
      ...baseResponse,
      specializedExport: {
        watermarkId: WM,
        code: "x",
        css: "",
        strippedVaultMetadata: true,
        files: [{ path: "uiux-export/SynthesizedPage.tsx", contents: "export {}", sha256: SHA }],
        manifest,
      },
    });
    expect(parsed.specializedExport?.files).toHaveLength(1);
    expect(parsed.specializedExport?.manifest?.components[0]?.license).toBe("MIT");
  });

  it.each([
    "../escape.ts",
    "uiux-export/../../etc/passwd",
    "/abs/path.ts",
    "C:/win/path.ts",
    "c:evil.ts",
    "uiux-export\\components\\a.ts",
    "uiux-export//double.ts",
    "uiux-export/./dot.ts",
    "",
    "uiux-export/bad name.ts",
  ])("rejects the unsafe export path %j", (bad) => {
    expect(isSafeExportPath(bad)).toBe(false);
    expect(HostExportFileSchema.safeParse({ path: bad, contents: "", sha256: SHA }).success).toBe(false);
  });

  it("accepts package-relative export paths", () => {
    for (const ok of ["uiux-export/page.css", "uiux-export/components/spotlight-bento/lib/cn.ts", "uiux-export/shared/@scope/a.ts"]) {
      expect(isSafeExportPath(ok)).toBe(true);
    }
  });

  it("rejects extra keys and bad hashes in export files and manifests", () => {
    expect(HostExportFileSchema.safeParse({ path: "uiux-export/a.ts", contents: "", sha256: SHA, extra: 1 }).success).toBe(false);
    expect(HostExportFileSchema.safeParse({ path: "uiux-export/a.ts", contents: "", sha256: "nothex" }).success).toBe(false);
    expect(HostExportManifestSchema.safeParse({ ...manifest, sourceRepo: "x" }).success).toBe(false);
    expect(HostExportManifestSchema.safeParse({ ...manifest, entry: "../x.tsx" }).success).toBe(false);
  });

  it("defaults the host source export tenant flag to false", () => {
    const tenant = TenantPolicySchema.parse({ tenantId: "t", apiKey: "key-12345678", namespaces: ["default"] });
    expect(tenant.allowHostSourceExport).toBe(false);
    expect(TenantPolicySchema.parse({ ...tenant, allowHostSourceExport: true }).allowHostSourceExport).toBe(true);
  });

  it("keeps the license text optional on provenance", () => {
    expect(ComponentProvenanceSchema.parse({ originType: "open-source-curated", license: "MIT" }).licenseText).toBeUndefined();
    expect(ComponentProvenanceSchema.parse({ originType: "adapted", license: "MIT", licenseText: "MIT License\nCopyright (c) 2024 A" }).licenseText).toContain("Copyright");
  });

  it("builds a full diagnostic envelope with the export compile code", () => {
    expect(DiagnosticCodeSchema.parse("ERR_GATE_EXPORT_COMPILE")).toBe("ERR_GATE_EXPORT_COMPILE");
    const envelope = DiagnosticEnvelopeSchema.parse({
      code: "ERR_GATE_EXPORT_COMPILE",
      error: "composer_operation_failed",
      message: "The exported package did not compile.",
      traceId: "trace-1",
      ownerModule: "GATE",
      faultDomain: "quality_gate",
      retryable: false,
      targetRef: { componentId: "spotlight-bento", gateId: "EXPORT" },
      suggestedAction: "Use hosted-bundle or remove the component and retry.",
    });
    expect(envelope.ownerModule).toBe("GATE");
  });
});
