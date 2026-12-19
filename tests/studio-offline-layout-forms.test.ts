import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const entries = [
  ["react-use-measure", "react-use-measure"],
  ["@floating-ui/dom", "floating-ui-dom"],
  ["@internationalized/date", "internationalized-date"],
  ["zod", "zod-4"],
  ["zod@3.25.76", "zod-3"],
  ["react-resizable-panels", "react-resizable-panels"],
  ["vaul", "vaul"],
  ["@floating-ui/react", "floating-ui-react"],
  ["@dnd-kit/core", "dnd-kit-core"],
  ["@dnd-kit/modifiers", "dnd-kit-modifiers"],
  ["@dnd-kit/sortable", "dnd-kit-sortable"],
  ["@dnd-kit/utilities", "dnd-kit-utilities"],
  ["@shadcn/react/message-scroller", "shadcn-react-message-scroller"],
  ["@shadcn/react/questionnaire", "shadcn-react-questionnaire"],
  ["@react-stately/color", "react-stately-color"],
  ["@hookform/resolvers/zod", "hookform-resolvers-zod"],
  ["react-hook-form", "react-hook-form"],
] as const;

describe("Studio offline layout and form dependencies", () => {
  it.each(entries)("resolves reviewed entry %s", (specifier, name) => {
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${name}.mjs?v=`);
    expect(url).not.toContain("/vendor/npm");
  });

  it.each(["message-scroller", "questionnaire"])("shares pinned and unversioned %s runtime", subpath => {
    const current = getLocalPreviewVendorUrl(`@shadcn/react/${subpath}`);
    expect(current).toBeDefined();
    expect(getLocalPreviewVendorUrl(`@shadcn/react@0.3.1/${subpath}`)).toBe(current);
    expect(getLocalPreviewVendorUrl(`@shadcn/react@0.1.0/${subpath}`)).toBeUndefined();
  });

  it("keeps the two Zod generations distinct", () => {
    const modern = getLocalPreviewVendorUrl("zod");
    const legacy = getLocalPreviewVendorUrl("zod@3.25.76");
    expect(modern).toBeDefined();
    expect(legacy).toBeDefined();
    expect(legacy).not.toBe(modern);
    expect(getLocalPreviewVendorUrl("zod@2.0.0")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("zod-legacy")).toBeUndefined();
  });

  it("accepts only reviewed compatible version ranges", () => {
    for (const [name, range] of [
      ["@hugeicons/core-free-icons", "^4.3.3"],
      ["radix-ui", "^1.4.3"],
      ["@internationalized/date", "^3.12.1"],
      ["react-resizable-panels", "^4.14.2"],
      ["react-resizable-panels", "^4.15.0"],
      ["react-resizable-panels", "^4"],
    ] as const) {
      const url = getLocalPreviewVendorUrl(name);
      expect(url, name).toBeDefined();
      expect(getLocalPreviewVendorUrl(name, [`${name}@${range}`])).toBe(url);
      expect(getLocalPreviewVendorUrl(name, [`${name}@0.0.1`])).toBeUndefined();
    }
  });

  it("does not expose unreviewed subpaths", () => {
    for (const specifier of [
      "@shadcn/react/private",
      "@hookform/resolvers/private",
      "@dnd-kit/core/internal",
      "react-hook-form/package.json",
      "react-resizable-panels/../private",
      "zod/private",
    ]) {
      expect(getLocalPreviewVendorUrl(specifier)).toBeUndefined();
    }
  });
});
