import type { ComponentFramework, StyleSystem } from "@uiux-agent/schema";
import { ComposerError } from "../errors.js";

/**
 * Level-2 host export package as the composer builds it: plain text files
 * under `uiux-export/`, before sanitization, compile check and watermark.
 */
export type ExportFileKind = "page" | "style" | "behavior" | "component" | "shared" | "notice";

export interface ExportFile {
  path: string;
  contents: string;
  kind: ExportFileKind;
  /** Component files: the component they belong to. */
  componentId?: string;
}

export interface ExportComponent {
  componentId: string;
  license: string;
  files: string[];
}

export interface HostExportPackage {
  framework: ComponentFramework;
  styleSystem?: StyleSystem;
  /** Page file path. */
  entry: string;
  files: ExportFile[];
  /** npm package -> version range, for everything the package imports. */
  dependencies: Record<string, string>;
  missingDependencies: string[];
  requiresTailwind: boolean;
  components: ExportComponent[];
  /**
   * Vault paths and private repo names the sanitizer rescans for. Internal to
   * the server: never part of a response, a file or the manifest.
   */
  privateNames: string[];
}

export const EXPORT_ROOT = "uiux-export";
/** Replaced by the tenant watermark when the package is sanitized. */
export const EXPORT_WATERMARK_TOKEN = "uiux-wm-pending";

/**
 * A package that cannot be built or does not compile. The export is generated
 * by the server, so this is a generator or mother-source defect: fail closed,
 * never retry with the model. Messages are fixed text without paths.
 */
export function exportCompileError(message: string, componentId?: string, cause?: unknown): ComposerError {
  return new ComposerError(
    {
      code: "ERR_GATE_EXPORT_COMPILE",
      ownerModule: "GATE",
      faultDomain: "quality_gate",
      httpStatus: 422,
      message,
      retryable: false,
      targetRef: { gateId: "EXPORT", ...(componentId ? { componentId } : {}) },
      suggestedAction: "Use hosted-bundle delivery, or remove the affected component and retry the export.",
    },
    { cause },
  );
}
