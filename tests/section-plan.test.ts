import { DeterministicPlanner, promptTitle, type PlaneAReadOnlyCatalog } from "@uiux-agent/composer";
import type { GenerateUiRequest, PublicComponentContract } from "@uiux-agent/schema";
import { describe, expect, it } from "vitest";

/**
 * Spec 16, section planning: one mother component per page section, the hero
 * searched first and kept, fillers only for required sections with no fit,
 * and a page-wide preference for one source library and for components that
 * ship an author demo.
 */

function contract(id: string, category: string, extra: Partial<PublicComponentContract> = {}): PublicComponentContract {
  const name = id.split("/").pop()!;
  return {
    id,
    namespace: "default",
    name,
    displayName: name,
    version: "1.0.0",
    tier: "block",
    category,
    framework: "react-tsx",
    styleSystem: "tailwind",
    summary: `${name} summary`,
    useCases: [],
    antiPatterns: [],
    visualTags: [],
    interactionPrimitives: [],
    motionProfile: { library: "css", intensity: "balanced", supportsReducedMotion: true },
    propsContract: [],
    events: [],
    slots: [],
    customizableDimensions: [],
    variants: [],
    designTokenRefs: [],
    externalPackageNames: [],
    qualityScore: 82,
    updatedAt: "2026-11-25T00:00:00.000Z",
    ...extra,
  } as PublicComponentContract;
}

/** A catalog whose search returns everything, ranked by how many query words a component's text holds. */
function catalog(items: PublicComponentContract[], withDemo: string[] = []): PlaneAReadOnlyCatalog & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async searchCapabilities(query, limit) {
      queries.push(query);
      const words = query.toLowerCase().split(/\s+/);
      const hits = (item: PublicComponentContract) => words.filter((word) => `${item.id} ${item.category}`.toLowerCase().includes(word)).length;
      return [...items].sort((a, b) => hits(b) - hits(a)).slice(0, limit);
    },
    getPublicContractsByIds: (ids) => items.filter((item) => ids.includes(item.id)),
    getDesignTokens: () => null,
    usageExampleIds: (ids) => new Set(ids.filter((id) => withDemo.includes(id))),
  };
}

const request = (prompt: string): GenerateUiRequest => ({ namespace: "default", prompt, deliveryMode: "hosted-bundle" } as GenerateUiRequest);

describe("section planning", () => {
  it("fills a landing page section by section, hero first, with fillers for a missing CTA and footer", async () => {
    const items = [
      contract("acme/pricing-table", "pricing"),
      contract("acme/feature-bento", "features"),
      contract("acme/hero-aurora", "hero-landing"),
      contract("acme/navbar", "navigation"),
      contract("acme/testimonial-wall", "social-proof"),
    ];
    const lib = catalog(items);
    const blueprint = await new DeterministicPlanner().plan({ request: request("AI 产品落地页"), catalog: lib });
    expect(lib.queries[0]).toMatch(/^hero /);
    expect(blueprint.layoutArchetype).toBe("landing");
    expect(blueprint.nodes.map((node) => [node.region, node.componentId])).toEqual([
      ["toolbar", "acme/navbar"],
      ["hero", "acme/hero-aurora"],
      ["main", "acme/feature-bento"],
      ["grid", "acme/testimonial-wall"],
      ["grid", "acme/pricing-table"],
      ["detail", "custom/cta"],
      ["footer", "custom/footer"],
    ]);
    expect(blueprint.nodes.find((node) => node.componentId === "custom/cta")?.strategy).toBe("create");
    expect(blueprint.nodes.every((node) => node.rationale.startsWith("Section "))).toBe(true);
    expect(blueprint.title).toBe("AI 产品落地页");
  });

  it("keeps the hero even when other sections would fill the page, and never exceeds seven sections", async () => {
    const items = [
      contract("a/hero-one", "hero"), contract("a/navbar", "navigation"), contract("a/feature-grid", "features"),
      contract("a/testimonials", "testimonial"), contract("a/pricing", "pricing"), contract("a/faq", "faq"),
      contract("a/cta-banner", "cta"), contract("a/footer", "footer"),
    ];
    const blueprint = await new DeterministicPlanner().plan({ request: request("SaaS landing page"), catalog: catalog(items) });
    expect(blueprint.nodes.length).toBe(7);
    expect(blueprint.nodes.some((node) => node.region === "hero")).toBe(true);
    expect(blueprint.nodes.some((node) => node.componentId === "a/footer")).toBe(true);
    expect(blueprint.nodes.some((node) => node.strategy === "create")).toBe(false);
  });

  it("prefers the hero's source library and components with an author demo", async () => {
    const items = [
      contract("other/feature-cards", "features"),
      contract("mine/hero", "hero"),
      contract("mine/feature-showcase", "features"),
      contract("third/footer", "footer"),
      contract("fourth/footer", "footer"),
    ];
    const blueprint = await new DeterministicPlanner().plan({ request: request("product landing page"), catalog: catalog(items, ["fourth/footer"]) });
    const ids = blueprint.nodes.map((node) => node.componentId);
    expect(ids).toContain("mine/feature-showcase");
    expect(ids).not.toContain("other/feature-cards");
    expect(ids).toContain("fourth/footer");
  });

  it("only places components the host framework can mount", async () => {
    const items = [
      contract("v/hero", "hero", { framework: "vue-sfc" }),
      contract("h/hero", "hero", { framework: "html-css-js" }),
      contract("r/features", "features"),
    ];
    const hostStack = { framework: "vue-sfc" } as Parameters<DeterministicPlanner["plan"]>[0]["hostStack"];
    const blueprint = await new DeterministicPlanner().plan({ request: request("landing page"), catalog: catalog(items), hostStack });
    const ids = blueprint.nodes.map((node) => node.componentId);
    expect(ids).not.toContain("r/features");
    expect(ids.some((id) => id === "v/hero" || id === "h/hero")).toBe(true);
    expect(blueprint.targetFramework).toBe("vue-sfc");
  });

  it("keeps explicit component picks as they are", async () => {
    const items = [contract("a/hero", "hero"), contract("a/pricing", "pricing")];
    const lib = catalog(items);
    const blueprint = await new DeterministicPlanner().plan({ request: { ...request("landing page"), componentIds: ["a/pricing"] }, catalog: lib });
    expect(blueprint.nodes.map((node) => node.componentId)).toEqual(["a/pricing"]);
    expect(lib.queries).toEqual([]);
  });

  it("titles a page from the prompt, not from a component name", () => {
    expect(promptTitle("帮我做一个 AI 产品发布落地页，带首屏和定价")).toBe("AI 产品发布落地页");
    expect(promptTitle("Build me a launch page for Nova. Dark theme.")).toBe("Launch page for Nova");
    expect(promptTitle("")).toBe("Custom Experience");
  });
});
