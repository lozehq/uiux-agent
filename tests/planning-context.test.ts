import { PublicComponentContractSchema, type GenerateUiRequest } from "@uiux-agent/schema";
import { ClaudePlanner, type PlaneAReadOnlyCatalog } from "@uiux-agent/composer";
import { describe, expect, it, vi } from "vitest";
import { preparePlanningContext } from "../packages/composer/src/plane-a/planning-context.js";

const request: GenerateUiRequest = { namespace: "demo", prompt: "Agent workspace", deliveryMode: "hosted-bundle" };
const contract = (id: string) => PublicComponentContractSchema.parse({
  id, namespace: "demo", name: id, displayName: id, version: "1.0.0", tier: "primitive", category: "status", framework: "react-tsx", styleSystem: "css-modules",
  summary: "Task status", useCases: [], antiPatterns: [], visualTags: [], interactionPrimitives: [],
  motionProfile: { library: "none", intensity: "subtle", supportsReducedMotion: true }, propsContract: [], events: [], slots: [], customizableDimensions: [], variants: [], designTokenRefs: [], externalPackageNames: ["react"], qualityScore: 90, updatedAt: "2026-11-26T00:00:00Z",
});
const a = contract("a"), b = contract("b"), c = contract("c");
function catalog(): PlaneAReadOnlyCatalog {
  return { getDesignTokens: vi.fn(() => null), getPublicContractsByIds: vi.fn(() => [a]), searchCapabilities: vi.fn(async () => [a]) };
}

describe("bounded, preloaded Plane A context", () => {
  it("loads explicit contracts once, strips private extras and never searches", async () => {
    const cat = catalog();
    vi.mocked(cat.getPublicContractsByIds).mockReturnValue([{ ...a, sourceFiles: ["PRIVATE_MARKER"] } as typeof a]);
    const prepared = await preparePlanningContext({ ...request, componentIds: ["a"] }, cat);
    expect(prepared.explicit).toBe(true);
    expect(prepared.candidates.map(x => x.id)).toEqual(["a"]);
    expect(JSON.stringify(prepared.candidates)).not.toContain("PRIVATE_MARKER");
    expect(cat.getPublicContractsByIds).toHaveBeenCalledWith(["a"]);
    expect(await prepared.search("other", 4)).toMatchObject({ status: "search_stopped", reason: "explicit_selection" });
    expect(cat.searchCapabilities).not.toHaveBeenCalled();
    expect(cat.getDesignTokens).toHaveBeenCalledTimes(1);
  });

  it("preloads discovery and reuses equivalent concurrent searches regardless of the requested limit", async () => {
    const cat = catalog();
    vi.mocked(cat.searchCapabilities).mockResolvedValueOnce([a]).mockResolvedValue([b, c]);
    const prepared = await preparePlanningContext(request, cat);
    expect(prepared.candidates).toEqual([a]);
    const [one, two] = await Promise.all([prepared.search("  tool    timeline ", 1), prepared.search("TOOL TIMELINE", 6)]);
    expect(one).toEqual([b]);
    expect(two).toEqual([b, c]);
    expect(cat.searchCapabilities).toHaveBeenCalledTimes(2); // initial retrieval plus one new query
  });

  it("stops when a supplemental search adds no candidates, even if the model changes the query", async () => {
    const cat = catalog();
    const prepared = await preparePlanningContext(request, cat);
    expect(await prepared.search("another wording", 6)).toEqual([a]);
    expect(await prepared.search("a third wording", 6)).toMatchObject({ status: "search_stopped", reason: "no_new_candidates" });
    expect(cat.searchCapabilities).toHaveBeenCalledTimes(2);
  });

  it("reserves a strict supplemental budget before concurrent tools run", async () => {
    const cat = catalog();
    vi.mocked(cat.searchCapabilities).mockResolvedValueOnce([a]).mockImplementation(async q => [contract(q)]);
    const prepared = await preparePlanningContext(request, cat);
    const results = await Promise.all(["one", "two", "three", "four"].map(q => prepared.search(q, 6)));
    expect(results.slice(2)).toEqual([
      expect.objectContaining({ status: "search_stopped", reason: "budget_exhausted" }),
      expect.objectContaining({ status: "search_stopped", reason: "budget_exhausted" }),
    ]);
    expect(cat.searchCapabilities).toHaveBeenCalledTimes(3);
  });

  it("keeps context and budgets request-scoped", async () => {
    const cat = catalog();
    const first = await preparePlanningContext(request, cat);
    const second = await preparePlanningContext(request, cat);
    await first.search("extra", 6);
    expect(await second.search("extra", 6)).toEqual([a]);
    expect(cat.searchCapabilities).toHaveBeenCalledTimes(4);
  });

  it("gives the planner candidates and tokens upfront and no search tool for explicit IDs", async () => {
    const cat = catalog();
    const toolRunner = vi.fn(params => ({
      async *[Symbol.asyncIterator]() {
        expect(params.tools.map((t: { name: string }) => t.name)).not.toContain("plan_search_capabilities");
        const payload = JSON.parse(params.messages[0].content);
        expect(payload.candidates).toEqual([a]);
        expect(payload.designTokens).toBeNull();
        expect(params.output_config.effort).toBe("medium");
        expect(params.max_iterations).toBe(3);
        const tool = params.tools.find((t: { name: string }) => t.name === "plan_submit_blueprint");
        await tool.run({ blueprintVersion: "1.0", title: "Agent", intentSummary: "Workspace", targetFramework: "react-tsx", layoutArchetype: "workspace",
          nodes: [{ nodeId: "node-a", componentId: "a", region: "main", strategy: "reuse", title: "Status", summary: "Task status", rationale: "Fits the request." }] });
        yield {
          async *[Symbol.asyncIterator]() {},
          async finalMessage() { return { model: "fixture", content: [{ type: "text", text: "Done" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }; },
        };
      },
    }));
    const planner = new ClaudePlanner({ client: { beta: { messages: { toolRunner } } } as never });
    expect((await planner.plan({ request: { ...request, componentIds: ["a"] }, catalog: cat })).nodes[0]?.componentId).toBe("a");
    expect(cat.searchCapabilities).not.toHaveBeenCalled();
  });
});
