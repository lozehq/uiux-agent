import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const entries = [
  ["sonner", "sonner"],
  ["react-day-picker", "react-day-picker"],
  ["react-day-picker/locale", "react-day-picker-locale"],
  ["@daypicker/react", "daypicker-react"],
  ["@daypicker/persian", "daypicker-persian"],
  ["input-otp", "input-otp"],
  ["date-fns", "date-fns"],
  ["date-fns/locale", "date-fns-locale"],
  ["embla-carousel-react", "embla-carousel-react"],
  ["border-beam", "border-beam"],
  ["@phosphor-icons/react", "phosphor-icons-react"],
  ...["20/solid", "24/outline", "24/solid", "16/solid"].map(sub =>
    [`@heroicons/react/${sub}`, `heroicons-react-${sub.replace("/", "-")}`]),
  ...["fa6", "fa", "md", "io5", "hi2", "bs", "tb", "fi", "ri", "hi", "lu",
    "pi", "bi", "io", "go", "rx", "si", "fc", "ai", "gi", "gr", "im"].map(sub =>
    [`react-icons/${sub}`, `react-icons-${sub}`]),
];

describe("Studio offline utility and icon dependencies", () => {
  it.each(entries)("resolves reviewed browser entry %s", (specifier, filename) => {
    const url = getLocalPreviewVendorUrl(specifier!);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(url).not.toContain("/vendor/npm");
  });

  it("does not alias arbitrary icon families or private files", () => {
    for (const spec of [
      "react-icons/private",
      "react-icons/fa/internal",
      "@heroicons/react/99/solid",
      "@phosphor-icons/react/package.json",
      "react-day-picker/private",
      "date-fns/../../private",
    ]) {
      expect(getLocalPreviewVendorUrl(spec)).toBeUndefined();
    }
  });

  it("keeps incompatible versions out of the current graph", () => {
    expect(getLocalPreviewVendorUrl("react-day-picker@9.11.1")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("date-fns", ["date-fns@2.30.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("sonner", ["sonner@0.0.1"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("embla-carousel-react@7.0.0")).toBeUndefined();
  });

  it.each([
    ["shadcn/calendar", "react-day-picker"],
    ["hextaui/calendar", "react-day-picker"],
    ["cossui/calendar", "daypicker-react"],
    ["shadcn/calendar-hijri", "daypicker-persian"],
    ["shadcn/carousel", "embla-carousel-react"],
    ["shadcn-base-luma/input-otp", "input-otp"],
    ["spectrumui/beam-card", "border-beam"],
    ["watermelon/alert-12", "react-icons-fa6"],
    ["intentui/breadcrumbs", "heroicons-react-20-solid"],
    ["tuffui/action-button", "phosphor-icons-react"],
  ])("preserves original component %s with its reviewed offline dependency", async (id, name) => {
    const detail = catalog.getComponentDetail(id!, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    const result = await compiler.compileComponentPreview(detail, {
      mode: "raw", embed: true, useLocalTailwind: true,
    });
    expect(result.compileError, id).toBeNull();
    expect(result.usedDemo).toBe(false);
    expect(result.usedComponentId).toBe(id);
    expect(result.html).toContain(`/vendor/${name}.mjs?v=`);
    expect(result.html).not.toContain("allow-same-origin");
    expect(result.html).not.toContain("allow-forms");
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
    if (id === "shadcn/calendar-hijri") {
      expect(result.html).not.toContain("/vendor/npm-v5/react-day-picker/persian/");
      expect(result.html).toContain("/vendor/react-day-picker.mjs");
    }
  });
});
