import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStudioApp } from "@uiux-agent/studio";
import {
  extractShakenLucideImports,
  buildShakenLucideModule,
} from "../packages/studio/src/preview-lucide-shaker.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const styleLibDir = path.join(rootDir, "style-library");
const studioPkgDir = path.join(rootDir, "packages/studio");

describe("Preview speed optimization: Lucide tree-shaking & immutable Tailwind vendor", () => {
  let studio: ReturnType<typeof createStudioApp>;

  beforeAll(async () => {
    studio = createStudioApp({
      styleLibDir,
      resolveDir: studioPkgDir,
      publicMode: true,
      adminKey: "test-admin-secret-0123456789abcdef",
      analyticsDbPath: ":memory:",
    });
    await studio.ready();
  }, 60_000);

  afterAll(() => {
    studio.analytics.close();
  });

  it("extracts named lucide-react imports while ignoring TS type-only imports", () => {
    const code = `
      import type { LucideIcon } from "lucide-react";
      import { ArrowRight, Check as CheckMark, type LucideProps, FilePlay } from "lucide-react";
      export function Demo() { return <ArrowRight />; }
    `;
    const symbols = extractShakenLucideImports(code, "Demo.tsx");
    expect(symbols).toEqual(["ArrowRight", "Check", "FilePlay"]);

    const mod = buildShakenLucideModule(symbols!);
    expect(mod).not.toBeNull();
    expect(mod).toContain("ArrowRight");
    expect(mod).toContain("Check");
    expect(mod).toContain("FilePlay");
    expect(mod).toContain("createLucideIcon");
  });

  it("falls back to full external lucide-react for namespace imports or unknown symbols", () => {
    const nsCode = `
      import * as Icons from "lucide-react";
      export const X = Icons.ArrowRight;
    `;
    expect(extractShakenLucideImports(nsCode, "Ns.tsx")).toBeNull();

    const unknownCode = `
      import { TotallyFakeIconName9999 } from "lucide-react";
      export const Y = TotallyFakeIconName9999;
    `;
    expect(extractShakenLucideImports(unknownCode, "Unknown.tsx")).toBeNull();
  });

  it("bundles only used Lucide icons inline instead of importing the 620KB lucide-react vendor", async () => {
    const res = await studio.app.request("/api/preview/custom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Lucide Shaken Button",
        framework: "react",
        code: `
          import React from "react";
          import { ArrowRight, Check } from "lucide-react";
          export default function ShakenBtn() {
            return (
              <button className="inline-flex items-center gap-2 rounded-lg bg-black px-4 py-2 text-white">
                <Check className="h-4 w-4" />
                <span>Deploy</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            );
          }
        `,
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { html: string; compileError: string | null };
    expect(data.compileError).toBeNull();
    // Should NOT reference runtime `from "lucide-react"` (importmap still lists it for fallback,
    // so check the inline module script body specifically).
    const moduleScript = data.html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(moduleScript.length).toBeGreaterThan(200);
    expect(moduleScript).not.toMatch(/from\s*["']lucide-react["']/);
    expect(moduleScript).toContain("arrow-right");
    expect(moduleScript).toContain("lucide-");
    // Versioned Tailwind script URL unlocks immutable browser caching.
    expect(data.html).toContain('/vendor/tailwindcss-browser.js?v=v5');
  });

  it("serves versioned /vendor/tailwindcss-browser.js?v=v5 with immutable cache header", async () => {
    const res = await studio.app.request("/vendor/tailwindcss-browser.js?v=v5");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("renders infinite scroll, split view, sticky rail, queue loader and inspector stepper safely", async () => {
    const res = await studio.app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();

    // Three display modes including Split View
    expect(html).toContain('data-gmode="masonry"');
    expect(html).toContain('data-gmode="split"');
    expect(html).toContain('data-gmode="arc3d"');

    // Continuous browsing: infinite scroll sentinel, Split View renderer, Inspector Prev/Next stepper
    expect(html).toContain("infinite-sentinel");
    expect(html).toContain("fetchMoreGallery");
    expect(html).toContain("renderSplitGallery");
    expect(html).toContain("stepInspector");
    expect(html).toContain("insp-prev-btn");
    expect(html).toContain("insp-next-btn");

    // Performance primitives: bounded iframe queue, offscreen eviction, parent-cached Tailwind srcdoc
    expect(html).toContain("MAX_CONCURRENT_PREVIEW_LOADS");
    expect(html).toContain("evictOffscreenPreview");
    expect(html).toContain("ensureParentTailwindRuntime");

    // Sticky command rail
    expect(html).toContain("position: sticky");

    // Official open-source notice & GitHub link
    expect(html).toContain("oculi-oss-banner");
    expect(html).toContain("已正式开源");
    expect(html).toContain('href="https://github.com/lozehq/uiux-agent"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("dismissOssBanner");

    // Security redlines remain unbroken
    expect(html).not.toContain("allow-same-origin");
    expect(html).not.toContain("allow-forms");
  });
});
