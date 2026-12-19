import { createHash } from "node:crypto";
import type { RegistryStore } from "@uiux-agent/core";
import type {
  CompatibilityIssue,
  ComponentFramework,
  DeliveryMode,
  HostStackProfile,
  PublicComponentContract,
  UiBlueprint,
} from "@uiux-agent/schema";
import { UiBlueprintSchema } from "@uiux-agent/schema";
import { ComposerError } from "../errors.js";

export interface CompatibilityInput {
  blueprint: UiBlueprint;
  namespace: string;
  deliveryMode: DeliveryMode;
  explicitComponentIds: Set<string>;
  store: RegistryStore;
  /** Normalized host stack. When present the host framework is the target. */
  hostStack?: HostStackProfile;
}

export interface SolvedBlueprint {
  blueprint: UiBlueprint;
  resolution: import("@uiux-agent/schema").CompatibilityResolution;
  contracts: PublicComponentContract[];
}

function conflict(namespace: string, contracts: PublicComponentContract[]): ComposerError {
  const issues: CompatibilityIssue[] = [{
    severity: "error",
    code: "FRAMEWORK_MISMATCH",
    nodeIds: [],
    componentIds: contracts.map((contract) => contract.id),
    message: contracts.map((contract) => `${contract.id}:${contract.framework}`).join(", "),
  }];
  return new ComposerError({
    code: "ERR_SYNTH_COMPAT_CONFLICT",
    ownerModule: "SYNTH",
    faultDomain: "compatibility",
    httpStatus: 422,
    message: `Explicit components have incompatible frameworks: ${issues[0]!.message}.`,
    targetRef: { namespace, componentId: contracts[1]?.id ?? contracts[0]?.id },
    suggestedAction: "Choose one non-HTML framework, or use hosted-bundle when mixing HTML with one web framework.",
    issues,
  });
}

function validateExplicitAssets(
  namespace: string,
  deliveryMode: DeliveryMode,
  explicitIds: string[],
  contracts: PublicComponentContract[],
): void {
  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  for (const id of explicitIds) {
    if (!byId.has(id)) {
      throw new ComposerError({
        code: "ERR_SYNTH_ASSET_NOT_FOUND",
        ownerModule: "SYNTH",
        faultDomain: "compatibility",
        httpStatus: 404,
        message: `Requested component "${id}" is not available in namespace "${namespace}".`,
        targetRef: { namespace, componentId: id },
        suggestedAction: "Search Plane A capabilities and use an existing component ID.",
      });
    }
  }
  const frameworks = new Set(contracts.map((contract) => contract.framework));
  const nonHtml = new Set([...frameworks].filter((framework) => framework !== "html-css-js"));
  if ((deliveryMode === "specialized-export" && frameworks.size > 1) || nonHtml.size > 1) {
    throw conflict(namespace, contracts);
  }
}

function explicitNode(contract: PublicComponentContract): UiBlueprint["nodes"][number] {
  return {
    nodeId: `node-${contract.id}`,
    region: /hero|banner/i.test(`${contract.category} ${contract.name}`) ? "hero" : "main",
    strategy: "reuse",
    componentId: contract.id,
    title: contract.displayName,
    summary: contract.summary,
    rationale: "Restored because the caller explicitly requested this capability.",
  };
}

function virtualNode(
  node: UiBlueprint["nodes"][number],
  reason: string,
  namespace: string,
  store: RegistryStore,
): UiBlueprint["nodes"][number] {
  if (node.strategy === "create" && !store.getPublicContract(namespace, node.componentId)) {
    return node;
  }
  const rawSlug = node.componentId.split("/").pop() ?? "custom";
  const slug = rawSlug.replaceAll(/[^a-zA-Z0-9_-]+/g, "-") || "custom";
  const digest = createHash("sha256").update(`${node.nodeId}:${node.componentId}`).digest("hex").slice(0, 10);
  const base = `custom/${slug}-${digest}`;
  let componentId = base;
  let suffix = 2;
  while (store.getPublicContract(namespace, componentId)) {
    componentId = `${base}-${suffix++}`;
  }
  return { ...node, strategy: "create", componentId, rationale: reason };
}

function targetFramework(
  requested: ComponentFramework,
  deliveryMode: DeliveryMode,
  explicitContracts: PublicComponentContract[],
  plannedContracts: PublicComponentContract[],
  hostStack: HostStackProfile | undefined,
): ComponentFramework {
  if (explicitContracts.length > 0) {
    return explicitContracts.find((contract) => contract.framework !== "html-css-js")?.framework
      ?? explicitContracts[0]!.framework;
  }
  if (hostStack) return hostStack.framework;
  if (deliveryMode === "hosted-bundle" && requested === "html-css-js") {
    return plannedContracts.find((contract) => contract.framework !== "html-css-js")?.framework ?? requested;
  }
  return requested;
}

export function resolveBlueprintCompatibility(input: CompatibilityInput): SolvedBlueprint {
  const { namespace, deliveryMode, explicitComponentIds, store } = input;
  const explicitIds = [...explicitComponentIds];
  const explicitContracts = store.getPublicContractsByIds(namespace, explicitIds);
  validateExplicitAssets(namespace, deliveryMode, explicitIds, explicitContracts);
  const explicitById = new Map(explicitContracts.map((contract) => [contract.id, contract]));

  let plannedNodes = input.blueprint.nodes.map((node) => ({ ...node }));
  if (explicitIds.length > 0) {
    const explicitSet = new Set(explicitIds);
    const seen = new Set<string>();
    plannedNodes = plannedNodes.filter((node) => {
      if (!explicitSet.has(node.componentId) || seen.has(node.componentId)) return false;
      seen.add(node.componentId);
      if (node.strategy === "create") node.strategy = "reuse";
      return true;
    });
    for (const id of explicitIds) {
      if (!seen.has(id)) plannedNodes.push(explicitNode(explicitById.get(id)!));
    }
  }

  const initialIds = [...new Set(plannedNodes.map((node) => node.componentId))];
  const initialContracts = store.getPublicContractsByIds(namespace, initialIds);
  const byId = new Map(initialContracts.map((contract) => [contract.id, contract]));
  const effectiveFramework = targetFramework(
    input.blueprint.targetFramework,
    deliveryMode,
    explicitContracts,
    initialContracts.filter((contract) => plannedNodes.some((node) => node.componentId === contract.id && node.strategy !== "create")),
    input.hostStack,
  );
  // Lazily fetch replacement candidates per category only when an implicit node needs one.
  const replacementPools = new Map<string, PublicComponentContract[]>();
  const candidatesFor = (category: string): PublicComponentContract[] => {
    const key = category.toLowerCase();
    let list = replacementPools.get(key);
    if (!list) {
      list = store.listPublicContractsByFilter(namespace, {
        framework: effectiveFramework,
        category,
      });
      replacementPools.set(key, list);
    }
    return list;
  };
  const issues: CompatibilityIssue[] = [];
  if (input.hostStack && explicitContracts.length > 0 && effectiveFramework !== input.hostStack.framework) {
    issues.push({
      severity: "warning",
      code: "HOST_STACK_MISMATCH",
      nodeIds: [],
      componentIds: explicitIds,
      message: `Explicit components are ${effectiveFramework} but the host is ${input.hostStack.framework}; the explicit choice wins.`,
      resolution: "explicit-wins",
    });
  }
  const replacedNodes: import("@uiux-agent/schema").CompatibilityResolution["replacedNodes"] = [];
  const nodes: UiBlueprint["nodes"] = [];

  for (const original of plannedNodes) {
    let node = { ...original };
    if (node.strategy === "create") {
      nodes.push(virtualNode(node, "The planner requested a newly synthesized node.", namespace, store));
      continue;
    }
    let contract = byId.get(node.componentId);
    if (!contract) {
      issues.push({
        severity: "warning",
        code: "MISSING_ASSET",
        nodeIds: [node.nodeId],
        componentIds: [node.componentId],
        message: `Planned asset "${node.componentId}" is unavailable; a custom node will be created.`,
        resolution: "create",
      });
      nodes.push(virtualNode(node, "The planned asset was unavailable, so the solver selected a custom fallback.", namespace, store));
      continue;
    }

    const htmlAllowed = deliveryMode === "hosted-bundle" &&
      contract.framework === "html-css-js" && effectiveFramework !== "html-css-js";
    if (contract.framework !== effectiveFramework && !htmlAllowed) {
      if (explicitComponentIds.has(node.componentId)) {
        throw conflict(namespace, [contract]);
      }
      const replacement = candidatesFor(contract.category).find((candidate) =>
        candidate.framework === effectiveFramework &&
        candidate.category === contract!.category &&
        candidate.id !== contract!.id &&
        !nodes.some((existing) => existing.componentId === candidate.id)
      );
      if (replacement) {
        replacedNodes.push({
          nodeId: node.nodeId,
          fromComponentId: node.componentId,
          toComponentId: replacement.id,
          reason: `Replaced ${contract.framework} with target framework ${effectiveFramework}.`,
        });
        issues.push({
          severity: "warning",
          code: "FRAMEWORK_MISMATCH",
          nodeIds: [node.nodeId],
          componentIds: [node.componentId, replacement.id],
          message: `Replaced "${node.componentId}" with compatible "${replacement.id}".`,
          resolution: "replace",
        });
        node = {
          ...node,
          componentId: replacement.id,
          title: replacement.displayName,
          summary: replacement.summary,
          rationale: `Compatibility solver selected ${replacement.id} for ${replacement.category}.`,
        };
        contract = replacement;
      } else if (input.hostStack) {
        issues.push({
          severity: "warning",
          code: "HOST_STACK_MISMATCH",
          nodeIds: [node.nodeId],
          componentIds: [node.componentId],
          message: `No ${effectiveFramework} asset exists for ${contract.category}; "${node.componentId}" (${contract.framework}) is kept and runs on its own runtime inside the isolated preview.`,
          resolution: "native-runtime",
        });
      } else {
        issues.push({
          severity: "warning",
          code: "FRAMEWORK_MISMATCH",
          nodeIds: [node.nodeId],
          componentIds: [node.componentId],
          message: `No ${effectiveFramework} replacement exists for "${node.componentId}"; a custom node will be created.`,
          resolution: "create",
        });
        nodes.push(virtualNode(node, "No compatible same-category asset was available.", namespace, store));
        continue;
      }
    } else if (htmlAllowed) {
      issues.push({
        severity: "warning",
        code: "FRAMEWORK_MISMATCH",
        nodeIds: [node.nodeId],
        componentIds: [node.componentId],
        message: "The HTML/CSS capability will be adapted into the hosted runtime rather than hard-combined as source.",
        resolution: "hosted-adaptation",
      });
    }
    nodes.push(node);
  }

  const finalIds = nodes.filter((node) => node.strategy !== "create").map((node) => node.componentId);
  const finalById = new Map(store.getPublicContractsByIds(namespace, finalIds).map((contract) => [contract.id, contract]));
  const finalContracts = nodes.flatMap((node) => {
    if (node.strategy === "create") return [];
    const contract = finalById.get(node.componentId);
    return contract ? [contract] : [];
  });
  const styles = [...new Set(finalContracts.map((contract) => contract.styleSystem))];
  if (styles.length > 1) {
    issues.push({
      severity: "warning",
      code: "STYLE_CONFLICT",
      nodeIds: nodes.map((node) => node.nodeId),
      componentIds: [...new Set(finalContracts.map((contract) => contract.id))],
      message: `Mixed style systems (${styles.join(", ")}) require CSS-token bridging.`,
      resolution: "css-token-bridge",
    });
  }
  const motionLibraries = finalContracts.map((contract) => contract.motionProfile.library);
  const heavy = new Set(["gsap", "framer-motion", "motion", "webgl"]);
  const activeHeavy = [...new Set(motionLibraries.filter((library) => heavy.has(library)))];
  if (activeHeavy.length > 1 || motionLibraries.filter((library) => library === "webgl").length > 1) {
    issues.push({
      severity: "warning",
      code: "MOTION_CONFLICT",
      nodeIds: nodes.map((node) => node.nodeId),
      componentIds: [...new Set(finalContracts.map((contract) => contract.id))],
      message: `Multiple heavy motion runtimes (${activeHeavy.join(", ")}) should be reduced during synthesis.`,
      resolution: "reduce-secondary-motion",
    });
  }

  const solvedBlueprint = UiBlueprintSchema.parse({
    ...input.blueprint,
    targetFramework: effectiveFramework,
    nodes,
  });
  return {
    blueprint: solvedBlueprint,
    contracts: finalContracts,
    resolution: {
      compatible: true,
      targetFramework: effectiveFramework,
      selectedComponentIds: [...new Set(finalContracts.map((contract) => contract.id))],
      replacedNodes,
      issues,
    },
  };
}
