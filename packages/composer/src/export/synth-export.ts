import type { GenerateUiRequest, HostStackProfile } from "@uiux-agent/schema";
import type { HostExportMode } from "../plane-b/host-runtime.js";
import type { GenerationTraceRecorder } from "../trace/recorder.js";
import { buildHostExport, type HostExportInput } from "./host-export.js";
import type { HostExportPackage } from "./export-types.js";

/** Export mode is on only for a Level-2 request with a host stack from a tenant the server allowed. */
export function hostExportMode(
  request: GenerateUiRequest,
  hostStack: HostStackProfile | undefined,
  hostSourceExport: boolean | undefined,
): HostExportMode | undefined {
  return hostStack && hostSourceExport === true && request.deliveryMode === "specialized-export"
    ? { hostFramework: hostStack.framework }
    : undefined;
}

/** Build the host export and record the step; a failure is a generator defect and fails the request. */
export function buildTracedHostExport(input: HostExportInput, trace?: GenerationTraceRecorder): HostExportPackage {
  try {
    const pkg = buildHostExport(input);
    trace?.step(
      "delivery",
      "export_build",
      "ok",
      `Built the ${pkg.framework} host export: ${pkg.files.length} file(s), ${pkg.components.length} mounted component(s), ${pkg.missingDependencies.length} package(s) the host still has to install.`,
    );
    return pkg;
  } catch (error) {
    // Fixed wording only; the error carries no paths.
    trace?.step("delivery", "export_build", "error", "The host export could not be built from the preview page.");
    throw error;
  }
}
