import type { SessionPatchChanges, SynthesizedUiOutput, UiBlueprint, UiIr } from "@uiux-agent/schema";
import { verifyScopedCssDiff } from "./scoped-css.js";
import {
  extractJsxNodeFragments,
  extractStaticNodeFragments,
  maskJsxTarget,
  normalizeCodeOutsideRenderedHtml,
  renderedHtmlWithMaskedTarget,
} from "./static-markup.js";

export interface PatchIntegrityInput {
  previousUiIr: UiIr;
  previousOutput?: SynthesizedUiOutput | null;
  requirePreviousOutput?: boolean;
  targetNodeId: string;
  changes?: SessionPatchChanges;
  candidate: SynthesizedUiOutput;
}

export interface BlueprintIntegrityInput {
  blueprint: UiBlueprint;
  candidate: SynthesizedUiOutput;
}

export interface PatchIntegrityResult {
  valid: boolean;
  violations: string[];
}

function validateCapabilities(expected: string[], candidate: SynthesizedUiOutput, violations: string[]): void {
  const actual = candidate.usedCapabilities.map((capability) => capability.id).sort();
  if (JSON.stringify([...expected].sort()) !== JSON.stringify(actual)) {
    violations.push("The synthesis changed the required capability set or component ownership.");
  }
}

function validateCandidateAnchors(nodeIds: string[], candidate: SynthesizedUiOutput, violations: string[]): void {
  const fragments = extractStaticNodeFragments(candidate.appModuleTs);
  for (const nodeId of nodeIds) {
    const matches = fragments.get(nodeId) ?? [];
    if (matches.length !== 1) {
      violations.push(`Expected exactly one rendered data-uiux-node fragment for "${nodeId}", found ${matches.length}.`);
    }
  }
}

export function validateBlueprintIntegrity({ blueprint, candidate }: BlueprintIntegrityInput): PatchIntegrityResult {
  const violations: string[] = [];
  validateCandidateAnchors(blueprint.nodes.map((node) => node.nodeId), candidate, violations);
  validateCapabilities(
    blueprint.nodes.filter((node) => node.strategy !== "create").map((node) => node.componentId),
    candidate,
    violations,
  );
  return { valid: violations.length === 0, violations };
}

function validateSpecializedExport(
  previousOutput: SynthesizedUiOutput,
  candidate: SynthesizedUiOutput,
  previousUiIr: UiIr,
  targetNodeId: string,
  htmlChanged: boolean,
  violations: string[],
): void {
  const before = previousOutput.specializedPageTsx?.trim() ? previousOutput.specializedPageTsx : undefined;
  const after = candidate.specializedPageTsx?.trim() ? candidate.specializedPageTsx : undefined;
  if (before === undefined && after === undefined) return;
  if (!before || !after) {
    violations.push("The patch added or removed the specialized export representation.");
    return;
  }
  const beforeFragments = extractJsxNodeFragments(before);
  const afterFragments = extractJsxNodeFragments(after);
  const expectedIds = previousUiIr.nodes.map((node) => node.nodeId).sort();
  if (JSON.stringify([...afterFragments.keys()].sort()) !== JSON.stringify(expectedIds)) {
    violations.push("The specialized export changed the UI IR node set.");
  }
  for (const node of previousUiIr.nodes) {
    if ((beforeFragments.get(node.nodeId)?.length ?? 0) !== 1 || (afterFragments.get(node.nodeId)?.length ?? 0) !== 1) {
      violations.push(`Specialized export node "${node.nodeId}" is missing or ambiguous.`);
    }
  }
  if (maskJsxTarget(before, targetNodeId) !== maskJsxTarget(after, targetNodeId)) {
    violations.push("The specialized export changed code outside the target JSX subtree.");
  }
  if (htmlChanged && beforeFragments.get(targetNodeId)?.[0]?.text === afterFragments.get(targetNodeId)?.[0]?.text) {
    violations.push("The specialized export target did not change with the preview target.");
  }
}

function includesRenderedText(fragment: string, value: string): boolean {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
  return fragment.includes(value) || fragment.includes(escaped);
}

function capabilityMetadata(capability: SynthesizedUiOutput["usedCapabilities"][number] | undefined): string | undefined {
  return capability ? JSON.stringify({ name: capability.name, adaptations: capability.adaptations }) : undefined;
}

export function validatePatchIntegrity({
  previousUiIr,
  previousOutput,
  requirePreviousOutput = false,
  targetNodeId,
  changes,
  candidate,
}: PatchIntegrityInput): PatchIntegrityResult {
  const violations: string[] = [];
  if (!previousUiIr.nodes.some((node) => node.nodeId === targetNodeId)) {
    violations.push(`Target node "${targetNodeId}" does not exist in the previous UI IR.`);
  }
  validateCandidateAnchors(previousUiIr.nodes.map((node) => node.nodeId), candidate, violations);
  const expectedCapabilities = previousOutput
    ? previousOutput.usedCapabilities.map((capability) => capability.id)
    : previousUiIr.nodes.filter((node) => node.strategy !== "create").map((node) => node.componentId);
  validateCapabilities(expectedCapabilities, candidate, violations);

  if (!previousOutput) {
    if (requirePreviousOutput) {
      violations.push("The previous synthesized output is unavailable, so non-target DOM preservation cannot be proven.");
    }
    return { valid: violations.length === 0, violations };
  }

  const cssDiff = verifyScopedCssDiff(previousOutput.css, candidate.css, targetNodeId);
  if (!cssDiff.valid) {
    violations.push(...cssDiff.violations);
  }
  if (normalizeCodeOutsideRenderedHtml(previousOutput.appModuleTs) !== normalizeCodeOutsideRenderedHtml(candidate.appModuleTs)) {
    violations.push("The patch changed executable code or strings outside the target static node fragment.");
  }
  const previousMasked = renderedHtmlWithMaskedTarget(previousOutput.appModuleTs, targetNodeId);
  const candidateMasked = renderedHtmlWithMaskedTarget(candidate.appModuleTs, targetNodeId);
  if (previousMasked.length === 0 || JSON.stringify(previousMasked) !== JSON.stringify(candidateMasked)) {
    violations.push("The patch changed rendered HTML outside the target node fragment.");
  }
  const previousFragments = extractStaticNodeFragments(previousOutput.appModuleTs);
  const candidateFragments = extractStaticNodeFragments(candidate.appModuleTs);
  const beforeTarget = previousFragments.get(targetNodeId)?.[0];
  const afterTarget = candidateFragments.get(targetNodeId)?.[0];
  const htmlChanged = Boolean(beforeTarget && afterTarget && beforeTarget !== afterTarget);
  if (!beforeTarget || !afterTarget || (!htmlChanged && !cssDiff.changed)) {
    violations.push("The target preview fragment and target-scoped CSS did not change; refusing a no-op patch success.");
  }
  if (changes?.title && afterTarget && !includesRenderedText(afterTarget, changes.title)) {
    violations.push("The target preview fragment does not contain the requested title.");
  }
  if (changes?.summary && afterTarget && !includesRenderedText(afterTarget, changes.summary)) {
    violations.push("The target preview fragment does not contain the requested summary.");
  }
  validateSpecializedExport(previousOutput, candidate, previousUiIr, targetNodeId, htmlChanged, violations);
  const previousCapabilities = new Map(previousOutput.usedCapabilities.map((capability) => [capability.id, capability]));
  const candidateCapabilities = new Map(candidate.usedCapabilities.map((capability) => [capability.id, capability]));
  for (const node of previousUiIr.nodes) {
    if (node.nodeId === targetNodeId) continue;
    const before = previousFragments.get(node.nodeId) ?? [];
    const after = candidateFragments.get(node.nodeId) ?? [];
    if (before.length !== 1 || after.length !== 1 || before[0] !== after[0]) {
      violations.push(`Non-target node "${node.nodeId}" changed or its static DOM could not be verified.`);
    }
    const previousMetadata = capabilityMetadata(previousCapabilities.get(node.componentId));
    const candidateMetadata = capabilityMetadata(candidateCapabilities.get(node.componentId));
    if (previousMetadata !== candidateMetadata) {
      violations.push(`Non-target capability metadata changed for "${node.componentId}".`);
    }
  }
  return { valid: violations.length === 0, violations };
}
