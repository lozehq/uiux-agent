import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const galleryDependencies = [
  ["@base-ui/react/accordion", "base-ui-accordion"],
  ["@base-ui/react/button", "base-ui-button"],
  ["@base-ui/react/alert-dialog", "base-ui-alert-dialog"],
  ["@base-ui/react/drawer", "base-ui-drawer"],
  ["@tabler/icons-react", "tabler-icons-react"],
  ["radix-ui", "radix-ui"],
  ["radix-ui@1.4.3", "radix-ui-1-4-3"],
  ["@paper-design/shaders-react", "paper-design-shaders-react"],
  ["@hugeicons/core-free-icons", "hugeicons-core-free-icons"],
  ["@hugeicons/react", "hugeicons-react"],
  ["cmdk", "cmdk"],
] as const;

describe("Studio gallery offline browser dependencies", () => {
  it.each(galleryDependencies)("resolves %s without the dynamic npm proxy", (specifier, name) => {
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${name}.mjs?v=`);
    expect(url).not.toContain("/vendor/npm");
  });

  it("preserves explicitly pinned Radix versions", () => {
    const current = getLocalPreviewVendorUrl("radix-ui");
    const pinned = getLocalPreviewVendorUrl("radix-ui@1.4.3", ["radix-ui@1.4.3"]);
    expect(current).toBeDefined();
    expect(pinned).toBeDefined();
    expect(current).not.toEqual(pinned);
    expect(getLocalPreviewVendorUrl("radix-ui@0.0.1")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("radix-ui-legacy")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("radix-ui@1.4.3", ["radix-ui@1.8.1"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("radix-ui@1.8.1")).toBe(current);
  });

  it("does not substitute incompatible versions or arbitrary subpaths", () => {
    expect(getLocalPreviewVendorUrl("@base-ui/react/accordion", ["@base-ui/react@0.0.1"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@tabler/icons-react", ["@tabler/icons-react@0.0.1"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("cmdk/private")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("../private")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("unknown-package")).toBeUndefined();
  });
});
