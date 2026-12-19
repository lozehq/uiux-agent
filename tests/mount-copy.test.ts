import { describe, expect, it } from "vitest";
import { adoptPreviousMountCopy, applyMountCopy, buildHostSlotHtml, mountContent, stripFixedEmptyLists, validateMountCopy } from "@uiux-agent/composer";
import type { HostNodeMount } from "@uiux-agent/composer";

const reactMount: HostNodeMount = {
  kind: "react",
  content: "placeholder",
  spec: {
    props: { items: [{ id: "item-1", title: "A", href: "", badge: "New" }, { id: "item-2", title: "B", href: "" }], variant: "glass", count: 3 },
    callbacks: ["onSelect"],
    controlled: [],
    label: "Grid",
  },
};

describe("Claude-written mount copy", () => {
  it("exposes content props without the server-owned variant, and HTML text slots", () => {
    expect(Object.keys(mountContent(reactMount))).toEqual(["items", "count"]);
    const html: HostNodeMount = { kind: "html", content: "defaults", spec: { props: {}, callbacks: [], controlled: [], slots: { headline: "Page" } } };
    expect(mountContent(html)).toEqual({ headline: "Page" });
    expect(validateMountCopy(html, { headline: "A better headline" })).toEqual([]);
    expect(validateMountCopy(html, { eyebrow: "x" })[0]!.path).toBe("eyebrow");
  });

  it("checks types, item fields, list size, links and leaks", () => {
    expect(validateMountCopy(reactMount, { items: [{ id: "x", title: "Fast", badge: "Hot" }, { id: "y", title: "Safe" }], count: 5 })).toEqual([]);
    const issues = validateMountCopy(reactMount, {
      items: [{ id: "x", title: 4, href: "javascript:alert(1)" }],
      count: "five",
      variant: "elevated",
    }).map((issue) => issue.path);
    expect(issues).toEqual(expect.arrayContaining(["items[0].title", "items[0].href", "count", "variant"]));
    expect(validateMountCopy(reactMount, { items: [] })[0]!.path).toBe("items");
    expect(validateMountCopy(reactMount, { items: [{ id: "x", title: "@vault note" }] })[0]!.path).toBe("items[0].title");
    expect(validateMountCopy(reactMount, { items: [{ id: "x", title: "see grid/Grid.tsx" }] }, ["grid/Grid.tsx"])[0]!.path).toBe("items[0].title");
  });

  it("empties lists the server keeps empty instead of rejecting the copy", () => {
    const palette: HostNodeMount = {
      kind: "react",
      content: "placeholder",
      spec: { props: { commands: [{ id: "c1", label: "Open", shortcut: [] }], recent: [] }, callbacks: [], controlled: [], label: "Palette" },
    };
    const written = { commands: [{ id: "c1", label: "Open file", shortcut: ["⌘", "O"] }], recent: ["Deploy"] };
    expect(validateMountCopy(palette, written).map((issue) => issue.path)).toEqual(expect.arrayContaining(["commands[0].shortcut", "recent"]));
    const { props, emptied } = stripFixedEmptyLists(palette, written);
    expect(emptied).toEqual(["commands[0].shortcut", "recent"]);
    expect(props).toEqual({ commands: [{ id: "c1", label: "Open file", shortcut: [] }], recent: [] });
    expect(validateMountCopy(palette, props)).toEqual([]);
    expect(stripFixedEmptyLists(reactMount, { items: [{ id: "x", title: "Fast" }] }).emptied).toEqual([]);
  });

  it("rebuilds the slot and keeps earlier copy across a patch", () => {
    const slot = { nodeId: "n1", componentId: "grid", kind: "react" as const, slotHtml: buildHostSlotHtml("grid", reactMount), mount: reactMount };
    applyMountCopy(slot, { items: [{ id: "x", title: "Written copy" }] });
    expect(slot.slotHtml).toContain("Written copy");
    expect(slot.slotHtml).toContain("glass");
    const previous = `const MARKUP = ${JSON.stringify(`<section data-uiux-node="n1"><h2>Grid</h2>${slot.slotHtml}</section>`)};\nexport function mountApp(root) { root.innerHTML = MARKUP; }`;
    const fresh = { nodeId: "n1", componentId: "grid", kind: "react" as const, slotHtml: buildHostSlotHtml("grid", reactMount), mount: reactMount };
    expect(adoptPreviousMountCopy([fresh], previous)).toBe(1);
    expect(fresh.slotHtml).toBe(slot.slotHtml);
  });
});
