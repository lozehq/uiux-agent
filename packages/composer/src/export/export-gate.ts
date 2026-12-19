import { builtinModules } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";
import { packageRoot } from "../host-bundle.js";
import { compileVueSfc } from "../plane-b/vue-sfc.js";
import { EXPORT_ROOT, exportCompileError } from "./export-types.js";
import { parseHtmlFragment, type PageNode } from "./page-tree.js";

/**
 * GATE: offline compile check of a sanitized Level-2 host export. Every file
 * lives in an in-memory namespace; imports may only reach files of the
 * package or npm packages listed in the manifest (kept external, never read
 * from disk). Anything else (Node built-ins, paths outside the package,
 * unlisted packages, syntax errors) fails with ERR_GATE_EXPORT_COMPILE.
 * Compiler text can name paths, so it never reaches the error message.
 */
export interface HostExportGateInput {
  framework: string;
  entry: string;
  files: Array<{ path: string; contents: string }>;
  dependencies: Record<string, string>;
  components: Array<{ componentId: string; files: string[] }>;
}

export interface HostExportGateResult {
  /** Package files the page reaches through imports. */
  reached: string[];
}

const NAMESPACE = "uiux-export";
const PROBE_SUFFIXES = ["", ".tsx", ".ts", ".jsx", ".js", ".vue", ".css", "/index.tsx", "/index.ts", "/index.js"];
const BUILTINS = new Set(builtinModules.map((name) => name.replace(/^node:/, "")));

function loaderFor(file: string): esbuild.Loader {
  if (file.endsWith(".tsx")) return "tsx";
  if (file.endsWith(".jsx")) return "jsx";
  if (file.endsWith(".css")) return "css";
  if (/\.(m|c)?ts$/.test(file)) return "ts";
  return "js";
}

function htmlReferences(html: string): string[] {
  const refs: string[] = [];
  const visit = (nodes: PageNode[]): void => {
    for (const node of nodes) {
      if (node.type !== "element") continue;
      const tag = node.tag.toLowerCase();
      const attribute = tag === "script" ? "src" : tag === "link" ? "href" : undefined;
      const ref = attribute ? node.attrs.find((attr) => attr.name.toLowerCase() === attribute) : undefined;
      if (ref) refs.push(ref.value ?? "");
      visit(node.children);
    }
  };
  visit(parseHtmlFragment(html));
  return refs;
}

export async function checkHostExport(input: HostExportGateInput): Promise<HostExportGateResult> {
  const files = new Map(input.files.map((file) => [file.path, file.contents]));
  const componentOf = new Map<string, string>();
  for (const component of input.components) for (const file of component.files) componentOf.set(file, component.componentId);
  const failedComponent: { id?: string } = {};

  let entry = input.entry;
  if (input.framework === "html-css-js") {
    const html = files.get(input.entry) ?? "";
    const refs = htmlReferences(html).map((value) => {
      const ref = value.trim();
      if (!ref || /^(?:[a-z][a-z\d+.-]*:|\/)/i.test(ref) || ref.includes("\\")) {
        throw exportCompileError("The export page links a resource outside the package.");
      }
      let resource: string;
      try { resource = decodeURIComponent(ref.split(/[?#]/, 1)[0]!); }
      catch { throw exportCompileError("The export page links an invalid resource path."); }
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(input.entry), resource));
      if (!resolved.startsWith(`${EXPORT_ROOT}/`) || resource.startsWith("/") || resource.includes("\\")) {
        throw exportCompileError("The export page links a resource outside the package.");
      }
      return resolved;
    });
    if (refs.some((ref) => !files.has(ref))) throw exportCompileError("The export page links a file that is not in the package.");
    for (const component of input.components) {
      const sheets = component.files.filter((file) => file.endsWith(".css"));
      if (sheets.some((sheet) => !refs.includes(sheet))) throw exportCompileError("The export page does not link a component stylesheet.", component.componentId);
    }
    entry = `${EXPORT_ROOT}/page.js`;
  }
  if (!files.has(entry)) throw exportCompileError("The export has no page entry file.");

  const plugin: esbuild.Plugin = {
    name: "uiux-export-gate",
    setup(build) {
      const fail = (importer: string, why: string) => {
        const owner = componentOf.get(importer);
        if (owner) failedComponent.id = owner;
        return { errors: [{ text: `Export import blocked: ${why}.` }] };
      };
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return { path: args.path, namespace: NAMESPACE };
        if (args.kind === "url-token") return { path: args.path, external: true };
        const specifier = args.path;
        if (specifier.startsWith(".")) {
          const joined = path.posix.normalize(path.posix.join(path.posix.dirname(args.importer), specifier));
          if (!joined.startsWith(`${EXPORT_ROOT}/`)) return fail(args.importer, "path outside the package");
          for (const suffix of PROBE_SUFFIXES) {
            if (files.has(`${joined}${suffix}`)) return { path: `${joined}${suffix}`, namespace: NAMESPACE };
          }
          return fail(args.importer, "file not in the package");
        }
        if (specifier.startsWith("/") || specifier.startsWith("@/") || /^[A-Za-z]:/.test(specifier) || specifier.includes("\\")) {
          return fail(args.importer, "non-relative internal path");
        }
        if (specifier.startsWith("node:") || BUILTINS.has(packageRoot(specifier))) return fail(args.importer, "Node built-in module");
        if (Object.hasOwn(input.dependencies, packageRoot(specifier))) return { path: specifier, external: true };
        return fail(args.importer, "package not in the manifest");
      });
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, (args) => {
        const contents = files.get(args.path);
        if (contents === undefined) return { errors: [{ text: "Export file missing." }] };
        if (args.path.endsWith(".vue")) {
          try {
            return { contents: compileVueSfc(contents, args.path).code, loader: "ts" };
          } catch {
            failedComponent.id = componentOf.get(args.path);
            return { errors: [{ text: "Vue file did not compile." }] };
          }
        }
        return { contents, loader: loaderFor(args.path) };
      });
    },
  };

  let result: esbuild.BuildResult<{ metafile: true; write: false }>;
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      metafile: true,
      outdir: "uiux-export-gate-out",
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      logLevel: "silent",
      plugins: [plugin],
    });
  } catch (error) {
    const errors = (error as { errors?: Array<{ location?: { file?: string } | null }> }).errors ?? [];
    const file = errors.map((item) => item.location?.file?.replace(`${NAMESPACE}:`, "")).find((name) => name && componentOf.has(name));
    throw exportCompileError("The host export did not compile.", failedComponent.id ?? (file ? componentOf.get(file) : undefined), error);
  }
  const reached = Object.keys(result.metafile.inputs).map((key) => key.replace(`${NAMESPACE}:`, ""));
  if (input.framework !== "html-css-js") {
    for (const component of input.components) {
      if (component.files.length > 0 && !component.files.some((file) => reached.includes(file))) {
        throw exportCompileError("The export page does not import a mounted component.", component.componentId);
      }
    }
  }
  return { reached };
}
