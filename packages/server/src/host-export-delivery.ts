import {
  type GenerationTraceRecorder,
  type HostExportPackage,
  type SanitizedHostExport,
  checkHostExport,
  sanitizeHostExport,
} from "@uiux-agent/composer";

/**
 * Level-2 host export delivery: sanitize and watermark the package, then prove the
 * sanitized files still compile. Any failure throws and the request delivers nothing.
 */
export async function deliverHostExport(
  pkg: HostExportPackage,
  tenantId: string,
  artifactId: string,
  trace?: GenerationTraceRecorder,
): Promise<SanitizedHostExport> {
  const sanitized = sanitizeHostExport(pkg, tenantId, artifactId);
  try {
    await checkHostExport({
      framework: sanitized.manifest.framework,
      entry: sanitized.manifest.entry,
      files: sanitized.files,
      dependencies: sanitized.manifest.dependencies,
      components: sanitized.manifest.components,
    });
  } catch (error) {
    trace?.step("delivery", "export_gate", "compile_error", "The sanitized host export did not compile.");
    throw error;
  }
  trace?.step(
    "delivery",
    "export_gate",
    "ok",
    `The sanitized host export compiled: ${sanitized.files.length} file(s), all ${sanitized.manifest.components.length} component(s) reached from the entry.`,
  );
  return sanitized;
}
