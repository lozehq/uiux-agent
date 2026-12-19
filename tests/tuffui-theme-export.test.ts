import { expect, it } from "vitest";
import { PublicComponentContractSchema, PrivateComponentVaultSchema, GenerateUiRequestSchema } from "@uiux-agent/schema";
import { resolveHostStackProfile } from "@uiux-agent/core";
import { prepareHostStack } from "../packages/composer/src/plane-b/host-runtime.js";
import { buildHostSlotHtml } from "../packages/composer/src/plane-b/host-slots.js";
import { buildHostExport } from "../packages/composer/src/export/host-export.js";

it("carries the exact private runtime theme vocabulary into the host export", () => {
  const id = "tuffui/model-picker";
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
      { relativePath: "panel.tsx", role: "entry", language: "tsx", content: 'export const Panel = () => <div className="bg-surface-raised">Panel</div>;' },
      { relativePath: "_library-theme/theme/registry-theme.css", role: "style", language: "css",
        content: ":root { --surface-raised:#eeeeee; --surface-inset:#ffffff; } .dark { --surface-raised:#333333; }" },
    ],
    provenance: { originType: "open-source-curated", sourceRepo: "tuffui", license: "MIT" },
    internalDeps: [], externalDeps: {}, examples: [],
    extensionGuide: { safeMutationPoints: [], invariants: [], compositionTips: [], stateHooks: [] },
    updatedAt: "2026-01-01T00:00:00Z",
  });
  const closure = { components: [vault], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] };
  const request = GenerateUiRequestSchema.parse({ prompt: "Export a native panel", deliveryMode: "specialized-export",
    hostStack: { framework: "react-tsx", styleSystem: "tailwind" } });
  const prepared = prepareHostStack({ contracts: new Map([[id, contract]]),
    nodes: [{ nodeId: "panel", componentId: id, region: "main", strategy: "reuse", title: "Panel", summary: "", rationale: "test" }] as never,
    closure, pageTitle: "Panel", pageSummary: "", lang: "en", scheme: "light", exportMode: { hostFramework: "react-tsx" } });
  const slot = buildHostSlotHtml(id, prepared.mounts.get("panel")!);
  const output = { title: "Panel", designRationale: "Test", usedCapabilities: [{ id, name: "Panel", adaptations: [] }], css: "",
    appModuleTs: `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root){root.innerHTML=${JSON.stringify(`<main data-uiux-node="panel">${slot}</main>`)};mountHostNodes(root);}` };
  const pkg = buildHostExport({ request, hostStack: resolveHostStackProfile(request.hostStack)!, output,
    tokens: null, components: prepared.components, closure, lang: "en" });
  const exported = pkg.files.find(f => f.path === "uiux-export/tailwind-theme.css")!.contents;
  for (const sheet of prepared.bundle!.tailwindStyles!) expect(exported).toContain(sheet);
  expect(exported).toContain("@utility bg-*");
  expect(exported).toContain('--uiux-tuffui-color-surface-raised');
  expect(exported).not.toContain("#eeeeee"); // Values remain in the component-local theme file.
  const pageCss = pkg.files.find(f => f.path === "uiux-export/page.css")!.contents;
  expect(pageCss).toMatch(/\.uiux-export-root\s*\{[^}]*color:var\(--text-primary,\s*#0f172a\)/);
  expect(pageCss).toMatch(/\.uiux-export-root\s*\{[^}]*background:var\(--surface-canvas,\s*#f8fafc\)/);

  const preparedDark = prepareHostStack({ contracts: new Map([[id, contract]]),
    nodes: [{ nodeId: "panel", componentId: id, region: "main", strategy: "reuse", title: "Panel", summary: "", rationale: "test" }] as never,
    closure, pageTitle: "Panel", pageSummary: "", lang: "en", scheme: "dark", exportMode: { hostFramework: "react-tsx" } });
  const darkSlot = buildHostSlotHtml(id, preparedDark.mounts.get("panel")!);
  const darkOut = { ...output, appModuleTs: `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root){root.innerHTML=${JSON.stringify(`<main data-uiux-node="panel">${darkSlot}</main>`)};mountHostNodes(root);}` };
  const darkPkg = buildHostExport({ request, hostStack: resolveHostStackProfile(request.hostStack)!, output: darkOut,
    tokens: null, components: preparedDark.components, closure, lang: "en" });
  const darkPageCss = darkPkg.files.find(f => f.path === "uiux-export/page.css")!.contents;
  expect(darkPageCss).toMatch(/\.uiux-export-root\s*\{[^}]*background:var\(--surface-canvas,\s*#090b10\)/);
});
