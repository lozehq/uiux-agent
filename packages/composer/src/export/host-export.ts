import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { DesignTokenSystem, GenerateUiRequest, HostStackProfile, SynthesizedUiOutput } from "@uiux-agent/schema";
import { serializeDesignTokenCss } from "../bundler.js";
import { hostBaseDeclarations } from "../plane-b/host-page.js";
import { scopePageCss } from "../plane-b/page-css-scope.js";
import type { HostPreparedComponent } from "../plane-b/host-runtime.js";
import { HOST_BASE_TOKENS_CSS, HOST_TAILWIND_THEME_CSS } from "../plane-b/library-theme.js";
import { buildExportLayout, pageImport } from "./export-layout.js";
import { buildNoticesFile, exportDependencies } from "./export-manifest.js";
import { privateSourceNames } from "./export-sanitize-files.js";
import { EXPORT_ROOT, exportCompileError, type ExportComponent, type ExportFile, type HostExportPackage } from "./export-types.js";
import { extractPageBehaviors, transpileBehaviors } from "./page-behaviors.js";
import { buildHtmlPage, buildHtmlScript } from "./page-html.js";
import { buildReactPage } from "./page-react.js";
import { buildPageTree } from "./page-tree.js";
import { buildVuePage } from "./page-vue.js";

/**
 * SYNTH/EXP: build the Level-2 host export from the exact preview page. The
 * page, its styles and behavior code come from the final output; each
 * component placed in the page brings its reachable source files. The package
 * is not yet sanitized, compile-checked or watermarked (the server does that
 * with `sanitizeHostExport` and `checkHostExport`).
 */
export interface HostExportInput {
  request: GenerateUiRequest;
  hostStack: HostStackProfile;
  output: SynthesizedUiOutput;
  tokens: DesignTokenSystem | null;
  /** Components prepared in export mode (`PreparedHostStack.components`). */
  components: Map<string, HostPreparedComponent>;
  closure: PrivateBundleClosure;
  lang: string;
}

const PAGE_CSS = `${EXPORT_ROOT}/page.css`;
const TAILWIND_THEME_CSS = `${EXPORT_ROOT}/tailwind-theme.css`;
const BEHAVIORS = `${EXPORT_ROOT}/page-behaviors.ts`;

export function buildHostExport(input: HostExportInput): HostExportPackage {
  const { hostStack, output } = input;
  const framework = hostStack.framework;
  const tree = buildPageTree(output.appModuleTs, input.components);
  if (tree.componentIds.length === 0) throw exportCompileError("The page mounts no component, so there is no host export to build.");
  const used = tree.componentIds.map((id) => input.components.get(id)!);
  for (const component of used) {
    if (component.kind !== "html" && component.framework !== framework) {
      throw exportCompileError("A mounted component uses another framework than the host.", component.componentId);
    }
  }
  const layout = buildExportLayout(used, input.closure);
  const behaviorsTs = extractPageBehaviors(output.appModuleTs);
  // The preview shell gives its body a token-based font, text color and background; the export
  // scopes the same base to its own root, before the page CSS so the page's own rules still win.
  // Spec 17 §11.3: tokens and the page's own custom properties live on the export root, not on
  // :root or html, so names like --font-sans never reach the host app (Tailwind v4 uses the same names).
  // A host's Tailwind v4 resolves --default-(mono-)font-family on :root from its own fonts, and its
  // preflight gives kbd / code / pre that value, so the root resolves both again from the page's fonts.
  const darkPage = tree.mounts.some((mount) => mount.spec.scheme === "dark");
  const lightPage = !darkPage && tree.mounts.some((mount) => mount.spec.scheme === "light");
  const base = `.uiux-export-root { ${hostBaseDeclarations(lightPage ? "light" : "dark")} --default-font-family:var(--font-sans); --default-mono-font-family:var(--font-mono); }`;
  const pageCss = [
    serializeDesignTokenCss(input.tokens, ".uiux-export-root"),
    base,
    HOST_BASE_TOKENS_CSS,
    scopePageCss(output.css, { root: ".uiux-export-root", globalCustomProperties: false }).trim(),
  ].filter(Boolean).join("\n\n").concat("\n");

  const themeSheets = used.flatMap((component) => layout.components.get(component.componentId)?.themePaths ?? []);
  const htmlSheets = [
    ...themeSheets,
    ...used.filter((component) => component.kind === "html").flatMap((component) => layout.components.get(component.componentId)?.cssPaths ?? []),
  ];
  const files: ExportFile[] = [{ path: PAGE_CSS, contents: pageCss, kind: "style" }];
  let entry: string;
  if (framework === "html-css-js") {
    entry = `${EXPORT_ROOT}/index.html`;
    const sheets = [PAGE_CSS, ...htmlSheets].map((sheet) => pageImport(entry, sheet, true));
    files.unshift({ path: entry, contents: buildHtmlPage(tree, input.request.targetTitle ?? output.title, input.lang, sheets), kind: "page" });
    files.push({ path: `${EXPORT_ROOT}/page.js`, contents: buildHtmlScript(transpileBehaviors(behaviorsTs)), kind: "behavior" });
  } else if (framework === "react-tsx" || framework === "vue-sfc") {
    entry = `${EXPORT_ROOT}/SynthesizedPage.${framework === "react-tsx" ? "tsx" : "vue"}`;
    const imports = {
      pagePath: entry,
      behaviorsImport: pageImport(entry, BEHAVIORS, false),
      stylesheets: [PAGE_CSS, ...htmlSheets].map((sheet) => pageImport(entry, sheet, true)),
    };
    const page = framework === "react-tsx"
      ? buildReactPage(tree, input.components, layout.components, imports)
      : buildVuePage(tree, input.components, layout.components, imports);
    files.unshift({ path: entry, contents: page, kind: "page" });
    files.push({ path: BEHAVIORS, contents: behaviorsTs, kind: "behavior" });
  } else {
    throw exportCompileError("The host framework is not supported for export.");
  }
  files.push(...layout.files);

  const components: ExportComponent[] = used.map((component) => ({
    componentId: component.componentId,
    license: component.license,
    files: layout.components.get(component.componentId)?.files ?? [],
  }));
  const requiresTailwind = used.some((component) => component.styleSystem === "tailwind");
  if (requiresTailwind) files.push({
    path: TAILWIND_THEME_CSS,
    contents: [HOST_TAILWIND_THEME_CSS, ...new Set(used.flatMap(component => component.tailwindStyles ?? []))].join("\n"),
    kind: "style",
  });
  files.push(buildNoticesFile(components, input.closure, { requiresTailwind, darkPage }));
  const { dependencies, missingDependencies } = exportDependencies(framework, layout.packages, input.closure, tree.componentIds, input.request);
  return {
    framework,
    ...(hostStack.styleSystem ? { styleSystem: hostStack.styleSystem } : {}),
    entry,
    files,
    dependencies,
    missingDependencies,
    requiresTailwind,
    components,
    privateNames: privateSourceNames(input.closure),
  };
}
