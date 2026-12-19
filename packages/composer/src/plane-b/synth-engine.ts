import type {
  GenerateUiRequest,
  SessionPatchChanges,
  SynthesizedUiOutput,
  UiBlueprint,
  UiIr,
} from "@uiux-agent/schema";

export function blueprintFromPatch(
  previousUiIr: UiIr,
  request: GenerateUiRequest,
  targetNodeId: string,
  changes: SessionPatchChanges,
  previousOutput?: SynthesizedUiOutput | null,
): UiBlueprint {
  return {
    blueprintVersion: "1.0",
    title: previousOutput?.title ?? request.targetTitle ?? "Patched Experience",
    intentSummary: request.prompt,
    targetFramework: previousUiIr.targetFramework ?? "react-tsx",
    layoutArchetype: previousUiIr.layoutArchetype ?? "custom",
    nodes: previousUiIr.nodes.map((node) => {
      const update = node.nodeId === targetNodeId ? changes : {};
      return {
        nodeId: node.nodeId,
        region: node.region ?? "main",
        strategy: node.strategy ?? "reuse",
        componentId: node.componentId,
        title: update.title ?? node.title,
        summary: update.summary ?? node.summary,
        ...((update.variant ?? node.variant) ? { variant: update.variant ?? node.variant } : {}),
        ...((update.instructions ?? node.instructions) ? { instructions: update.instructions ?? node.instructions } : {}),
        rationale: node.nodeId === targetNodeId
          ? "Applied the requested local patch while retaining the node identity."
          : "Preserved from the previous UI IR revision.",
      };
    }),
  };
}
