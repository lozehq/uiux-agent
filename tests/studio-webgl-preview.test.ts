import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = new StyleCatalogStore(path.join(rootDir, "style-library"));
const compiler = new LivePreviewCompiler(catalog);
const formats = ["ts-tw", "ts-css", "js-tw", "js-css"] as const;

function fixtureProps(html: string): Record<string, unknown> | null {
  return JSON.parse(/\bFIXTURE_PROPS = (.+);\n/.exec(html)![1]!);
}

describe("Studio WebGL preview contracts", () => {
  it.each(formats)("gives Aurora %s a measured parent instead of a zero-height stage", async format => {
    const id = `reactbits/aurora-${format}`;
    const detail = catalog.getComponentDetail(id, true)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.render, "Aurora needs a sized wrapper rather than changing its shader height prop").toBeDefined();
    for (const mode of ["raw", "auto"] as const) {
      const preview = await compiler.compileComponentPreview(detail, { mode, useLocalTailwind: true });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      expect(fixtureProps(preview.html)).not.toBeNull();
    }
  });

  it("uses the authored World entry with valid globe configuration and arcs", async () => {
    const detail = catalog.getComponentDetail("aceternity/globe", true)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.exportName).toBe("World");
    const preview = await compiler.compileComponentPreview(detail, { mode: "raw", useLocalTailwind: true });
    expect(preview.compileError).toBeNull();
    const sample = fixtureProps(preview.html) as {
      globeConfig: { globeColor: string; emissive: string; pointSize: number };
      data: Array<{ order: number; startLat: number; startLng: number; endLat: number; endLng: number; arcAlt: number; color: string }>;
    };
    expect(sample).not.toBeNull();
    expect(sample.globeConfig.globeColor).toMatch(/^#[\da-f]{6}$/i);
    expect(sample.globeConfig.emissive).toMatch(/^#[\da-f]{6}$/i);
    expect(sample.globeConfig.pointSize).toBeGreaterThan(0);
    expect(sample.data.length).toBeGreaterThan(1);
    for (const arc of sample.data) {
      expect(arc.order).toBeGreaterThan(0);
      expect(Math.abs(arc.startLat)).toBeLessThanOrEqual(90);
      expect(Math.abs(arc.endLat)).toBeLessThanOrEqual(90);
      expect(Math.abs(arc.startLng)).toBeLessThanOrEqual(180);
      expect(Math.abs(arc.endLng)).toBeLessThanOrEqual(180);
      expect(arc.arcAlt).toBeGreaterThan(0);
      expect(arc.color).toMatch(/^#[\da-f]{6}$/i);
    }
  });

  it("includes a real country map without a missing-module stub", async () => {
    const detail = catalog.getComponentDetail("aceternity/globe", true)!;
    const preview = await compiler.compileComponentPreview(detail, { mode: "raw", useLocalTailwind: true });
    expect(preview.compileError).toBeNull();
    expect(preview.warnings).toEqual([]);
    expect(preview.html).not.toContain("studio-missing-stub");
    expect(preview.html).toContain("FeatureCollection");
    expect(preview.html).toContain("Polygon");
  });

  it("routes all globe runtime imports to one locally bundled Three graph", async () => {
    const detail = catalog.getComponentDetail("aceternity/globe", true)!;
    const originalDependencies = [...detail.dependencies];
    const preview = await compiler.compileComponentPreview(detail, { mode: "raw", useLocalTailwind: true });
    expect(preview.compileError).toBeNull();
    for (const name of ["three", "three-globe", "react-three-fiber", "react-three-drei"]) {
      expect(preview.html).toContain(`/vendor/${name}.mjs`);
    }
    expect(preview.html).not.toContain("/vendor/npm-");
    expect(detail.dependencies).toEqual(originalDependencies);
    // Other explicitly incompatible assets keep their original dependency policy.
    expect(getLocalPreviewVendorUrl("@react-three/fiber", ["@react-three/fiber@alpha"])).toBeUndefined();
  });

  it("uses the same map and runtime graph in the bound custom-code sandbox", async () => {
    const detail = catalog.getComponentDetail("aceternity/globe", true)!;
    const source = detail.sourceFiles.find(file => /\.[jt]sx?$/.test(file.fileName))!;
    const preview = await compiler.compileCustomCodePreview({
      code: source.content, framework: "react", fileName: source.fileName,
      previewSource: detail, mode: "raw", useLocalTailwind: true,
    });
    expect(preview.compileError).toBeNull();
    expect(preview.warnings).toEqual([]);
    expect(preview.html).toContain("/vendor/three-globe.mjs");
    expect(preview.html).not.toContain("studio-missing-stub");
  });
});
