import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const sources = [
  "shadcn", "shadcn-default", "shadcn-new-york",
  ...["aria", "base", "radix"].flatMap(family =>
    styles.map(style => `shadcn-${family}-${style}`)),
];

async function verify(id: string, exportName: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const original = detail.sourceFiles.map(file => file.content);
  const fixture = getReactPreviewFixture(detail);
  expect(fixture?.exportName, id).toBe(exportName);
  expect(fixture?.render, id).toBeTruthy();
  const jsx = `${fixture?.setup ?? ""} ${fixture?.render ?? ""}`;
  expect(jsx).toContain("<Component");
  expect(jsx).not.toMatch(/fetch\(|localStorage|sessionStorage|dangerouslySetInnerHTML/);
  for (const embed of [true, false]) {
    const result = await compiler.compileComponentPreview(detail, {
      mode: "raw", embed, useLocalTailwind: true,
    });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).toContain("function PreviewFixture(");
    expect(result.html).not.toContain("/vendor/npm-v5/");
    expect(result.html).not.toContain("allow-same-origin");
    expect(result.html).not.toContain("allow-forms");
    expect(result.html).not.toContain('data-preview-status="compile-error"');
    if (id === "devl/phase-builder" && embed) {
      expect(result.html).toContain('data-preview-layout="scroll"');
    }
  }
  expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  expect(getReactPreviewFixture({
    ...detail, id: `unrelated/${detail.slug}`, sourceId: "unrelated",
  })).toBeUndefined();
  return { fixture: fixture!, jsx };
}

describe("Studio native utility component assembly", () => {
  it("supplies a complete billing phase with a real Date and editable line items", async () => {
    const { jsx } = await verify("devl/phase-builder", "PhaseBuilder");
    expect(jsx).toContain("catalog=");
    expect(jsx).toContain("defaultPhase=");
    expect(jsx).toContain("new Date(");
    expect(jsx).toContain("discount:");
    expect(jsx).toContain("minimum:");
    expect(jsx).toContain("enabled:");
    expect(jsx).toContain("percent:");
    expect(jsx).toContain("amount:");
    expect(jsx).toContain("productId:");
    expect(jsx).toContain("quantity:");
    expect(jsx).toContain("repeat:");
    expect(jsx).toContain("timing:");
    expect(jsx).toContain("oneTime:");
  });

  it.each(sources)("assembles the original %s OTP input and six slots", async source => {
    const { fixture, jsx } = await verify(`${source}/input-otp`, "InputOTP");
    expect(jsx).toContain("TargetMod.InputOTPGroup");
    expect(jsx).toContain("TargetMod.InputOTPSlot");
    expect(jsx).toContain("TargetMod.InputOTPSeparator");
    expect(jsx).toContain("index=");
    expect(jsx.includes("maxLength={6}") || fixture.props?.maxLength === 6).toBe(true);
    expect(jsx).toContain("aria-label");
  });

  it.each(sources)("assembles the original %s carousel and navigation", async source => {
    const { jsx } = await verify(`${source}/carousel`, "Carousel");
    expect(jsx).toContain("TargetMod.CarouselContent");
    expect(jsx).toContain("TargetMod.CarouselItem");
    expect(jsx).toContain("TargetMod.CarouselPrevious");
    expect(jsx).toContain("TargetMod.CarouselNext");
    expect(jsx).toContain(".map(");
    expect(jsx).toContain("aria-label");
    expect(jsx).not.toMatch(/setInterval|setTimeout/);
  });

  it.each(sources)("mounts the original %s Sonner toaster with a repeatable notification", async source => {
    const { jsx } = await verify(`${source}/sonner`, "Toaster");
    expect(jsx).toContain('from "sonner"');
    expect(jsx).toContain("React.useEffect");
    expect(jsx).toContain("onClick");
    expect(jsx).toContain("Infinity");
    expect(jsx).toContain("closeButton");
    expect(jsx).not.toContain("setInterval");
  });
});
