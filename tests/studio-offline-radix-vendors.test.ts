import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";
import { previewVendorEntries } from "../packages/studio/src/preview-vendor-entries.js";

const versions = {
  slot: "1.5.0",
  label: "2.1.17",
  separator: "1.2.0",
  dialog: "1.3.1",
  tooltip: "1.4.1",
  "dropdown-menu": "2.2.1",
  select: "2.4.1",
  collapsible: "1.2.1",
  checkbox: "1.4.1",
  avatar: "1.3.1",
  popover: "1.3.1",
  switch: "1.4.1",
  accordion: "1.3.1",
  "use-controllable-state": "1.3.0",
  toggle: "1.2.1",
  "toggle-group": "1.2.1",
  tabs: "1.2.1",
  "scroll-area": "1.4.0",
  slider: "1.6.1",
  progress: "1.2.1",
  "radio-group": "1.5.1",
  toast: "1.3.1",
  "alert-dialog": "1.2.1",
  "hover-card": "1.2.1",
  "context-menu": "2.4.1",
  menubar: "1.2.1",
  "navigation-menu": "1.4.1",
  icons: "1.3.2",
  "aspect-ratio": "1.2.0",
};

describe("Studio offline Radix individual package graph", () => {
  it.each(Object.entries(versions))("maps react-%s to its reviewed version %s", (name, version) => {
    const spec = `@radix-ui/react-${name}`;
    const url = getLocalPreviewVendorUrl(spec);
    expect(url).toContain(`/vendor/radix-${name}.mjs?v=`);
    expect(url).not.toContain("/vendor/npm");
    expect(getLocalPreviewVendorUrl(`${spec}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${spec}@${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [`${spec}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${spec}@0.0.1`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${spec}/internal`)).toBeUndefined();
  });

  it("keeps individual modules separate from the legacy unified Radix dependency", () => {
    const current = getLocalPreviewVendorUrl("radix-ui");
    const legacy = getLocalPreviewVendorUrl("radix-ui@1.4.3");
    const slot = getLocalPreviewVendorUrl("@radix-ui/react-slot");
    expect(current).toBeDefined();
    expect(legacy).toBeDefined();
    expect(slot).toBeDefined();
    expect(new Set([current, legacy, slot]).size).toBe(3);
    expect(getLocalPreviewVendorUrl("radix-ui-legacy")).toBeUndefined();
  });

  it("registers every reviewed individual package exactly once", () => {
    const entries = previewVendorEntries.filter(entry => entry.packageName.startsWith("@radix-ui/react-"));
    expect(entries.length).toBe(Object.keys(versions).length);
    expect(new Set(entries.map(entry => entry.moduleId)).size).toBe(entries.length);
    expect(new Set(previewVendorEntries.map(entry => entry.name)).size).toBe(previewVendorEntries.length);
  });

  it("does not allow arbitrary Radix internals", () => {
    for (const spec of [
      "@radix-ui/react-unknown",
      "@radix-ui/react-slot/package.json",
      "@radix-ui/react-dialog/../../private",
      "@radix-ui/react-context",
      "@radix-ui/react-primitive",
    ]) {
      expect(getLocalPreviewVendorUrl(spec)).toBeUndefined();
    }
  });
});
