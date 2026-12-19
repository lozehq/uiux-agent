import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type * as esbuild from "esbuild";
import ts from "typescript";
import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { ComponentFramework, GenerateUiRequest, PublicComponentContract } from "@uiux-agent/schema";
import { EXPORT_FRAMEWORK_REASON, EXPORT_LICENSE_REASON, exportLicenseOf, isRedistributableLicense } from "../export/export-license.js";
import {
  HOST_RUNTIME_MODULE,
  VAULT_MODULE_PREFIX,
  isAllowedHostPackage,
  packageRoot,
  resolveVaultImport,
  type HostBundleInput,
  type HostBundleModule,
} from "../host-bundle.js";
import type { SolvedBlueprint } from "./compat-solver.js";
import { compileCssModule, isCssModulePath } from "./css-modules.js";
import { buildHostRuntimeSource, type HostMountKind, type HostRuntimeComponent } from "./host-mount-source.js";
import { buildNodeContent } from "./host-content.js";
import type { HostNodeMount } from "./host-content-types.js";
import { reactPropNames } from "./host-props-core.js";

export { displayTitle, isCjkLang, sectionCopy } from "./host-content.js";
export type { HostContentSource, HostMountSpec, HostNodeMount } from "./host-content-types.js";
import { collectPrivatePaths, findVaultMarkers } from "./leak-gate.js";
import { HOST_BASE_TOKENS_CSS, HOST_TAILWIND_THEME_CSS, isLibraryThemePath, libraryTailwindStyles, scopeLibraryTheme } from "./library-theme.js";
import { compileVueSfc } from "./vue-sfc.js";

/**
 * Plane B preparation for host-stack synthesis: turns each picked mother
 * component into modules the preview bundler can mount natively. A component
 * that cannot be shipped safely (unsupported stack, unknown package, a vault
 * marker that survives comment stripping, a compile error) falls back to the
 * template card for its node, with the reason recorded.
 */
type BlueprintNode = SolvedBlueprint["blueprint"]["nodes"][number];
type VaultRecord = PrivateBundleClosure["components"][number];

export interface HostFallback {
  nodeId: string;
  componentId: string;
  reason: string;
}

export interface PreparedHostStack {
  /** Null when no node could be mounted. */
  bundle: HostBundleInput | null;
  mounts: Map<string, HostNodeMount>;
  fallbacks: HostFallback[];
  tailwind: boolean;
  /** Every component that has at least one mounted node, for the Level-2 export. */
  components: Map<string, HostPreparedComponent>;
}

/** What the Level-2 host export needs to know about one mounted component. */
export interface HostPreparedComponent {
  componentId: string;
  /** Contract name, the preferred import name. */
  name: string;
  kind: HostMountKind;
  framework: ComponentFramework;
  styleSystem?: string;
  entryFile: string;
  exports: string[];
  /** Vault paths reachable from the entry (entry, helpers, styles, shared modules). */
  files: string[];
  /** HTML components: the entry fragment without comments and scripts. */
  html?: string;
  /** License name for the export ("internal" for in-house components without one). */
  license: string;
  /** The component's library foundation sheets, already scoped to its mount root. */
  themes?: Array<{ path: string; css: string }>;
  /** Component-scoped Tailwind vocabulary shared by preview and export. */
  tailwindStyles?: string[];
}

/** Level-2 host export: only components the export may ship are mounted. */
export interface HostExportMode {
  hostFramework: ComponentFramework;
}

export interface HostPrepareInput {
  nodes: BlueprintNode[];
  contracts: Map<string, PublicComponentContract>;
  closure: PrivateBundleClosure;
  pageTitle: string;
  pageSummary: string;
  lang: string;
  /** Explicit copy, including persisted session patches, takes precedence over neutral section copy. */
  nodeOverrides?: GenerateUiRequest["nodeOverrides"];
  exportMode?: HostExportMode;
  /** Private file paths a demo value must not carry; collected from the closure when absent. */
  privatePaths?: string[];
  /** Page color scheme (see `pageScheme`); a dark page switches component libraries to their dark theme. */
  scheme?: "light" | "dark";
}

interface PreparedComponent {
  runtime: HostRuntimeComponent;
  modules: Map<string, HostBundleModule>;
  css: string;
  /** React entry text or Vue script text, for props synthesis. */
  propsSource?: string;
  slotNames: string[];
  files: string[];
  /** Vault demo examples, read only for literal prop values. */
  examples: Array<{ title: string; code: string }>;
  /** Export the page mounts (a `XBlock` preview wrapper is replaced by its `X`). */
  mountName: string;
  /** The component's other script files, for type names its props refer to. */
  typeSources: string[];
  /** Its files point at image paths of the library's own site, which never ship. */
  localAssets: boolean;
  themes: Array<{ path: string; css: string }>;
  tailwindStyles: string[];
}

class HostPrepError extends Error {}

function stripScriptComments(text: string, fileName: string): string {
  return ts.transpileModule(text, {
    fileName,
    reportDiagnostics: false,
    compilerOptions: { removeComments: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  }).outputText;
}

const stripHtmlComments = (text: string): string => text.replace(/<!--[\s\S]*?-->/g, "");
const stripCssComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "");

function assertNoMarkers(text: string): void {
  if (findVaultMarkers(text).length > 0) {
    throw new HostPrepError("its source still carries a vault marker outside comments, so it was not shipped");
  }
}

function loaderFor(relativePath: string): esbuild.Loader {
  if (/\.tsx$/.test(relativePath)) return "tsx";
  if (/\.jsx$/.test(relativePath)) return "jsx";
  if (/\.(m|c)?ts$/.test(relativePath)) return "ts";
  return "js";
}

/** Walk imports from a seed module, registering every reachable vault file. */
function collectModules(
  seedKey: string,
  seed: HostBundleModule,
  available: Map<string, string>,
  modules: Map<string, HostBundleModule>,
): string {
  let css = "";
  const queue: Array<[string, HostBundleModule]> = [[seedKey, seed]];
  modules.set(seedKey, seed);
  while (queue.length > 0) {
    const [key, mod] = queue.shift()!;
    assertNoMarkers(stripScriptComments(mod.contents, key.endsWith(".vue") ? "module.ts" : key.slice(VAULT_MODULE_PREFIX.length)));
    for (const ref of ts.preProcessFile(mod.contents, true, true).importedFiles) {
      const specifier = ref.fileName;
      if (specifier.startsWith(".") || specifier.startsWith("@/")) {
        const target = resolveVaultImport(key, specifier, available);
        if (!target) throw new HostPrepError("one of its internal imports is not in the private closure");
        if (modules.has(target)) continue;
        const text = available.get(target)!;
        if (target.endsWith(".css")) {
          const sheet = stripCssComments(text);
          assertNoMarkers(sheet);
          if (isCssModulePath(target)) {
            const compiled = compileCssModule(target.slice(VAULT_MODULE_PREFIX.length), sheet);
            css += `${compiled.css}\n`;
            modules.set(target, { contents: compiled.js, loader: "js" });
            continue;
          }
          css += `${sheet}\n`;
          modules.set(target, { contents: "", loader: "js" });
          continue;
        }
        const next: HostBundleModule = { contents: text, loader: loaderFor(target) };
        modules.set(target, next);
        queue.push([target, next]);
      } else if (!isAllowedHostPackage(specifier)) {
        throw new HostPrepError(`it imports ${packageRoot(specifier)}, which the hosted preview does not ship`);
      }
    }
  }
  return css;
}

function exportNamesFor(mountName: string, vault: VaultRecord): string[] {
  const names = [mountName, ...vault.exports, ...vault.exports.map((name) => name.replace(/[^A-Za-z0-9_$]/g, "_"))];
  return [...new Set(names.filter((name) => name && name !== "default"))];
}

const PREVIEW_WRAPPER = /(Block|Demo|Preview|Example|Showcase)$/;

/**
 * Libraries often export a component together with the preview block their
 * docs site renders (`CtaSection` and `CtaSectionBlock`, which adds a variant
 * switcher). The page mounts the component itself.
 */
export function mountNameFor(contractName: string, exports: string[]): string {
  const base = contractName.replace(PREVIEW_WRAPPER, "");
  return base && base !== contractName && exports.includes(base) ? base : contractName;
}

const CONTAINER_PROPS = new Set(["children", "className", "class", "style", "id", "asChild", "as", "ref"]);

/** Props of a layout container (a grid, a wrapper) that renders nothing without children. */
export function isEmptyContainer(propNames: string[]): boolean {
  return propNames.includes("children") && propNames.every((name) => CONTAINER_PROPS.has(name));
}

const LOCAL_ASSET = /["'`]\/(?!\/)[\w\-./]+\.(svg|png|jpe?g|webp|gif|avif)["'`]/i;
const SCRIPT_FILE = /\.(tsx|ts|jsx|js|mjs|cjs)$/;

function prepareComponent(contract: PublicComponentContract, vault: VaultRecord, closure: PrivateBundleClosure): PreparedComponent {
  const available = new Map<string, string>();
  for (const file of vault.sourceFiles) available.set(`${VAULT_MODULE_PREFIX}${file.relativePath}`, file.content);
  for (const mod of closure.sharedModules) available.set(`${VAULT_MODULE_PREFIX}${mod.relativePath}`, mod.content);
  const entry = vault.sourceFiles.find((file) => file.relativePath === vault.entryFile) ?? vault.sourceFiles[0];
  if (!entry) throw new HostPrepError("the vault record has no source files");
  const entryKey = `${VAULT_MODULE_PREFIX}${entry.relativePath}`;
  const mountName = contract.framework === "react-tsx" ? mountNameFor(contract.name, vault.exports) : contract.name;
  const exportNames = exportNamesFor(mountName, vault);
  const modules = new Map<string, HostBundleModule>();
  const themes = vault.sourceFiles
    .filter((file) => isLibraryThemePath(file.relativePath))
    .map((file) => {
      const css = scopeLibraryTheme(stripCssComments(file.content), contract.id,
        vault.provenance.sourceRepo === "tuffui" ? file.relativePath : undefined);
      assertNoMarkers(css);
      return { path: file.relativePath, css };
    });
  const themeCss = themes.map((theme) => theme.css).join("\n");
  const tailwindStyles = vault.provenance.sourceRepo === "tuffui"
    ? themes.map(theme => libraryTailwindStyles(theme.css, contract.id, theme.path)).filter(Boolean) : [];
  const extras = (): Pick<PreparedComponent, "mountName" | "typeSources" | "localAssets" | "themes" | "tailwindStyles"> => {
    const scripts = [...modules].filter(([key]) => key !== entryKey && SCRIPT_FILE.test(key)).map(([, mod]) => mod.contents);
    return {
      mountName,
      typeSources: scripts,
      localAssets: [entry.content, ...scripts].some((text) => LOCAL_ASSET.test(text)),
      themes,
      tailwindStyles,
    };
  };

  const reached = (extra: string[] = []): string[] => [
    ...new Set([entry.relativePath, ...[...modules.keys()].map((key) => key.slice(VAULT_MODULE_PREFIX.length)), ...extra]),
  ];
  switch (contract.framework) {
    case "react-tsx": {
      const css = collectModules(entryKey, { contents: entry.content, loader: loaderFor(entry.relativePath) }, available, modules);
      const more = extras();
      if (isEmptyContainer(reactPropNames(entry.content, mountName, more.typeSources))) {
        throw new HostPrepError("it is a layout container that shows nothing without children, so its section would be empty");
      }
      return { runtime: { componentId: contract.id, kind: "react", moduleKey: entryKey, exportNames }, modules, css: `${themeCss}\n${css}`, propsSource: entry.content, slotNames: [], files: reached(), examples: vault.examples ?? [], ...more };
    }
    case "vue-sfc": {
      let compiled: ReturnType<typeof compileVueSfc>;
      try {
        compiled = compileVueSfc(entry.content, entry.relativePath);
      } catch {
        throw new HostPrepError("its Vue single-file component could not be compiled");
      }
      const sheet = stripCssComments(compiled.css);
      assertNoMarkers(sheet);
      const css = collectModules(entryKey, { contents: compiled.code, loader: "ts" }, available, modules);
      return { runtime: { componentId: contract.id, kind: "vue", moduleKey: entryKey, exportNames }, modules, css: `${themeCss}\n${sheet}\n${css}`, propsSource: compiled.scriptText, slotNames: [], files: reached(), examples: vault.examples ?? [], ...extras() };
    }
    case "html-css-js": {
      const html = stripHtmlComments(entry.content).replace(/<script\b[\s\S]*?<\/script\s*>/gi, "").trim();
      assertNoMarkers(html);
      if (!/^<[a-zA-Z]/.test(html)) throw new HostPrepError("its entry file is not an HTML fragment");
      const cssFiles = vault.sourceFiles.filter((file) => (file.language === "css" || file.relativePath.endsWith(".css")) && !isLibraryThemePath(file.relativePath));
      const css = cssFiles.map((file) => stripCssComments(file.content)).join("\n");
      assertNoMarkers(css);
      const slotNames = [...html.matchAll(/data-slot="([\w-]+)"/g)].map((match) => match[1]!);
      return { runtime: { componentId: contract.id, kind: "html", exportNames, html }, modules, css: `${themeCss}\n${css}`, slotNames, files: reached(cssFiles.map((file) => file.relativePath)), examples: [], ...extras() };
    }
    default:
      throw new HostPrepError(`${contract.framework} components are not mounted natively yet`);
  }
}

let tailwindScript: string | undefined;
function loadTailwindRuntime(): string {
  if (tailwindScript === undefined) {
    const require = createRequire(new URL("../../package.json", import.meta.url));
    tailwindScript = readFileSync(require.resolve("@tailwindcss/browser"), "utf8");
  }
  return tailwindScript;
}

/**
 * Plane B yes/no for planning (spec 16): would this component mount natively,
 * with every file it imports present? Plane A only ever sees the boolean.
 */
export function canMountOnHost(
  contract: PublicComponentContract,
  vault: VaultRecord,
  closure: PrivateBundleClosure,
  options: { forExport?: boolean } = {},
): boolean {
  try {
    if (options.forExport && !isRedistributableLicense(exportLicenseOf(vault.provenance))) return false;
    prepareComponent(contract, vault, closure);
    return true;
  } catch {
    return false;
  }
}

export function prepareHostStack(input: HostPrepareInput): PreparedHostStack {
  const prepared = new Map<string, PreparedComponent | HostPrepError>();
  const mounts = new Map<string, HostNodeMount>();
  const fallbacks: HostFallback[] = [];
  const components = new Map<string, HostPreparedComponent>();
  const privatePaths = input.privatePaths ?? collectPrivatePaths(input.closure);
  let tailwind = false;

  for (const node of input.nodes) {
    const contract = input.contracts.get(node.componentId);
    if (!contract) continue;
    let entry = prepared.get(contract.id);
    if (!entry) {
      const vault = input.closure.components.find((component) => component.id === contract.id);
      try {
        if (!vault) throw new HostPrepError("its private source was not in the closure");
        if (input.exportMode) {
          if (!isRedistributableLicense(exportLicenseOf(vault.provenance))) throw new HostPrepError(EXPORT_LICENSE_REASON);
          if (contract.framework !== input.exportMode.hostFramework && contract.framework !== "html-css-js") {
            throw new HostPrepError(EXPORT_FRAMEWORK_REASON);
          }
        }
        entry = prepareComponent(contract, vault, input.closure);
        components.set(contract.id, {
          componentId: contract.id,
          name: entry.mountName,
          kind: entry.runtime.kind,
          framework: contract.framework,
          ...(contract.styleSystem ? { styleSystem: contract.styleSystem } : {}),
          entryFile: vault.entryFile,
          exports: vault.exports,
          files: entry.files,
          license: exportLicenseOf(vault.provenance) ?? "unknown",
          ...(entry.runtime.kind === "html" && entry.runtime.html ? { html: entry.runtime.html } : {}),
          ...(entry.themes.length > 0 ? { themes: entry.themes } : {}),
          ...(entry.tailwindStyles.length > 0 ? { tailwindStyles: entry.tailwindStyles } : {}),
        });
      } catch (error) {
        entry = error instanceof HostPrepError ? error : new HostPrepError("its source could not be prepared");
      }
      prepared.set(contract.id, entry);
    }
    if (entry instanceof HostPrepError) {
      fallbacks.push({ nodeId: node.nodeId, componentId: contract.id, reason: entry.message });
      continue;
    }
    const content = buildNodeContent({
      kind: entry.runtime.kind,
      propsSource: entry.propsSource,
      mountName: entry.mountName,
      examples: entry.examples,
      slotNames: entry.slotNames,
      typeSources: entry.typeSources,
      localAssets: entry.localAssets,
    }, { id: contract.id, category: contract.category, name: contract.name }, {
      title: node.title, region: node.region, variant: node.variant,
    }, {
      pageTitle: input.pageTitle, pageSummary: input.pageSummary, lang: input.lang,
      override: input.nodeOverrides?.[node.componentId], privatePaths, scheme: input.scheme,
    });
    mounts.set(node.nodeId, { kind: entry.runtime.kind, ...content });
    if (contract.styleSystem === "tailwind") tailwind = true;
  }

  const used = [...prepared.values()].filter((entry): entry is PreparedComponent => !(entry instanceof HostPrepError));
  if (mounts.size === 0 || used.length === 0) return { bundle: null, mounts, fallbacks, tailwind: false, components };

  const modules = new Map<string, HostBundleModule>();
  const css: string[] = [HOST_BASE_TOKENS_CSS];
  for (const component of used) {
    for (const [key, mod] of component.modules) modules.set(key, mod);
    if (component.css.trim()) css.push(component.css);
  }
  modules.set(HOST_RUNTIME_MODULE, {
    contents: buildHostRuntimeSource(used.map(({ runtime }) => ({
      ...runtime,
      displayName: input.contracts.get(runtime.componentId)?.displayName ?? runtime.componentId,
    }))),
    loader: "js",
  });
  const inlineScripts = tailwind ? [loadTailwindRuntime()] : [];
  return {
    bundle: {
      modules,
      css: css.join("\n"),
      inlineScripts,
      ...(tailwind ? { tailwindStyles: [HOST_TAILWIND_THEME_CSS, ...used.flatMap(component => component.tailwindStyles)] } : {}),
      ...(input.scheme ? { scheme: input.scheme } : {}),
    },
    mounts,
    fallbacks,
    tailwind,
    components,
  };
}
