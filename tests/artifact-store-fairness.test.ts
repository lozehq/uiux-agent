import { describe, expect, it } from "vitest";
import { PreviewArtifactStore } from "@uiux-agent/composer";

function save(store: PreviewArtifactStore, tenantId: string, id: string) {
  return store.save({ artifactId: id, tenantId, namespace: "default", title: id, html: "<p></p>" });
}

describe("preview artifact store per-tenant cap", () => {
  it("evicts only the tenant's own oldest preview once it reaches its cap", () => {
    const store = new PreviewArtifactStore({ maxEntries: 100, maxEntriesPerTenant: 3 });
    save(store, "b", "b-1");
    for (let i = 1; i <= 5; i++) save(store, "a", `a-${i}`);

    expect(store.countForTenant("a")).toBe(3);
    expect(store.get("a-1", "a")).toBeNull();
    expect(store.get("a-2", "a")).toBeNull();
    expect(store.get("a-5", "a")).not.toBeNull();
    // The other tenant's link survives the flood.
    expect(store.get("b-1", "b")).not.toBeNull();
  });

  it("takes the slot from the largest tenant when the whole store is full", () => {
    const store = new PreviewArtifactStore({ maxEntries: 4, maxEntriesPerTenant: 4 });
    save(store, "quiet", "q-1");
    save(store, "noisy", "n-1");
    save(store, "noisy", "n-2");
    save(store, "noisy", "n-3");
    save(store, "other", "o-1");

    expect(store.size()).toBe(4);
    expect(store.get("q-1", "quiet")).not.toBeNull();
    expect(store.get("n-1", "noisy")).toBeNull();
    expect(store.get("o-1", "other")).not.toBeNull();
  });

  it("does not spend a second slot when an id is saved again", () => {
    const store = new PreviewArtifactStore({ maxEntries: 10, maxEntriesPerTenant: 2 });
    save(store, "a", "a-1");
    save(store, "a", "a-2");
    save(store, "a", "a-2");
    expect(store.countForTenant("a")).toBe(2);
    expect(store.get("a-1", "a")).not.toBeNull();
  });
});
