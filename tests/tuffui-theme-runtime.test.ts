import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PublicComponentContractSchema, PrivateComponentVaultSchema } from "@uiux-agent/schema";
import { compileHostedPreviewBundle } from "../packages/composer/src/bundler.js";
import { prepareHostStack } from "../packages/composer/src/plane-b/host-runtime.js";
import { componentScope, scopeLibraryTheme } from "../packages/composer/src/plane-b/library-theme.js";
import { findLibraryThemes } from "../packages/ingest/src/style-library-theme.js";

const css = findLibraryThemes([{ slug: "theme", files: [{ fileName: "registry-item.json" }] }], () => JSON.stringify({
  type: "registry:theme",
  cssVars: {
    light: { "surface-raised": "#eeeeee", "surface-inset": "#ffffff", brand: "#0071e3" },
    dark: { "surface-raised": "#333333", "surface-inset": "#222222", brand: "#0a84ff" },
  },
}), "tuffui")[0]!.content;

function host(id = "tuffui/model-picker", themePath = "_library-theme/theme/registry-theme.css") {
  const contract = PublicComponentContractSchema.parse({
    id, namespace: "default", name: "Panel", displayName: "Panel", tier: "composite", category: "ui",
    framework: "react-tsx", styleSystem: "tailwind", summary: "Panel", updatedAt: "2026-01-01T00:00:00Z",
    useCases: [], antiPatterns: [], visualTags: [], interactionPrimitives: [],
    motionProfile: { library: "none", intensity: "subtle", supportsReducedMotion: true },
    propsContract: [], events: [], slots: [], customizableDimensions: [], variants: [], designTokenRefs: [], externalPackageNames: [], qualityScore: 80,
  });
  const vault = PrivateComponentVaultSchema.parse({
    id, namespace: "default", contentHash: "test", entryFile: "panel.tsx", exports: ["Panel"],
    sourceFiles: [
      { relativePath: "panel.tsx", role: "entry", language: "tsx", content: 'export const Panel = () => <div className="bg-surface-raised"><div className="bg-surface-inset">Panel</div></div>;' },
      { relativePath: themePath, role: "style", language: "css", content: css },
    ],
    provenance: { originType: "open-source-curated", sourceRepo: id.split("/")[0], license: "MIT" },
    internalDeps: [], externalDeps: {}, examples: [],
    extensionGuide: { safeMutationPoints: [], invariants: [], compositionTips: [], stateHooks: [] },
    updatedAt: "2026-01-01T00:00:00Z",
  });
  return prepareHostStack({
    contracts: new Map([[id, contract]]),
    nodes: [{ nodeId: "panel", componentId: id, region: "main", strategy: "reuse", title: "Panel", summary: "", rationale: "test" }] as never,
    closure: { components: [vault], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] },
    pageTitle: "Theme regression", pageSummary: "", lang: "en", scheme: "dark",
  });
}

describe("TUFFUI theme to native Tailwind integration", () => {
  it("pairs TUFFUI surfaces with scoped background and foreground defaults, without replacing authored tokens", async () => {
    const sheet = host().components.get("tuffui/model-picker")!.themes![0]!.css;
    expect(sheet).toContain("--background: #ffffff");
    expect(sheet).toContain("--foreground: #18181b");
    expect(sheet).toContain("--muted-foreground: #52525b");
    expect(sheet).toContain("--background: #09090b");
    expect(sheet).toContain("--foreground: #fafafa");
    expect(sheet).toContain("--muted-foreground: #a1a1aa");
    const own = scopeLibraryTheme(":root { --background: ivory; --foreground: red; } .dark { --background: navy; --foreground: blue; }",
      "tuffui/model-picker", "_library-theme/theme/registry-theme.css");
    expect(own.indexOf("--background: ivory")).toBeGreaterThan(own.indexOf("--background: #ffffff"));
    expect(own.indexOf("--foreground: red")).toBeGreaterThan(own.indexOf("--foreground: #18181b"));
    expect(own.indexOf("--background: navy")).toBeGreaterThan(own.indexOf("--background: #09090b"));
    expect(own.indexOf("--foreground: blue")).toBeGreaterThan(own.indexOf("--foreground: #fafafa"));
    expect(host("other/model-picker").components.get("other/model-picker")!.themes![0]!.css).not.toContain("#18181b");
    expect(host("tuffui/model-picker", "_library-theme/other/theme.css").components.get("tuffui/model-picker")!.themes![0]!.css).not.toContain("#18181b");

    const sampleOut = { title: "Preview", designRationale: "Test", usedCapabilities: [], css: "", appModuleTs: "export function mountApp() {}" };
    const lightPreview = await compileHostedPreviewBundle(sampleOut, null, { host: { ...host().bundle!, scheme: "light" } });
    const darkPreview = await compileHostedPreviewBundle(sampleOut, null, { host: { ...host().bundle!, scheme: "dark" } });
    expect(lightPreview.css).toMatch(/html,body\{[^}]*background:var\(--surface-canvas,\s*#f8fafc\)/);
    expect(lightPreview.css).toMatch(/html,body\{[^}]*color:var\(--text-primary,\s*#0f172a\)/);
    expect(darkPreview.css).toMatch(/html,body\{[^}]*background:var\(--surface-canvas,\s*#090b10\)/);
  });

  it("matches dark on the mount root, as well as nested dark regions", () => {
    const scope = componentScope("tuffui/model-picker");
    const result = scopeLibraryTheme(css, "tuffui/model-picker");
    expect(result).toContain(`${scope}.dark`);
    expect(result).toContain(`${scope} .dark`);
    expect(result).not.toMatch(/(^|\n)\.dark\s*\{/);
  });

  it("forwards scoped color mappings into Tailwind, without installing page-global values", () => {
    const result = host();
    expect(result.fallbacks).toEqual([]);
    const styles = result.bundle!.tailwindStyles!.join("\n");
    expect(styles).toContain("@utility bg-*");
    expect(styles).toContain("--uiux-tuffui-color-surface-inset: var(--surface-inset)");
    expect(styles).toContain("--uiux-tuffui-color-surface-raised: var(--surface-raised)");
    expect(styles).toContain(componentScope("tuffui/model-picker"));
    expect(styles).not.toContain("#333333");
    expect(result.bundle!.css).not.toContain("@utility");
    expect(host("other/model-picker").bundle!.tailwindStyles!.join("\n")).not.toContain("@utility bg-*");
    expect(host("tuffui/model-picker", "_library-theme/other/theme.css").bundle!.tailwindStyles!.join("\n")).not.toContain("@utility bg-*");
  });

  it.runIf(process.env["UIUX_WRITE_THEME_FIXTURE"] === "1")("writes a minimal actual-runtime browser fixture without mother source", () => {
    const bundle = host().bundle!;
    const root = mkdtempSync(path.join(tmpdir(), "uiux-tuffui-theme-browser-"));
    const fixture = path.join(root, "theme.html");
    const html = `<!doctype html><html><head><meta charset="utf-8">
<style>${bundle.css}</style>
<style type="text/tailwindcss">${bundle.tailwindStyles!.join("\n")}</style>
${bundle.inlineScripts!.map(script => `<script>${script.replaceAll("</script", "<\\/script")}</script>`).join("\n")}
</head><body>
<section id="light" class="uiux-host-root" data-component-id="tuffui/model-picker"><div id="light-panel" class="bg-surface-raised"><div id="light-list" class="bg-surface-inset">Light panel</div></div></section>
<section id="dark" class="uiux-host-root dark" data-component-id="tuffui/model-picker"><div id="dark-panel" class="bg-surface-raised"><div id="dark-list" class="bg-surface-inset">Dark panel</div></div><div style="--surface-raised: rgb(255, 0, 0)"><div id="local" class="bg-surface-raised">Local override</div></div><div id="alpha" class="bg-brand/50">Opacity modifier</div></section>
<section class="uiux-host-root" data-component-id="other/panel" style="--surface-raised: rgb(0, 255, 0)"><div id="other" class="bg-surface-raised">Unrelated library</div></section>
<div id="outside" class="bg-surface-raised" style="--surface-raised: rgb(0, 0, 255)">Outside library</div>
</body></html>`;
    writeFileSync(fixture, html);
    console.log(JSON.stringify({ fixture }));
  });
});
