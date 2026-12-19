import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type * as esbuild from "esbuild";
import type { VendorEdges } from "./host-vendor-cache.js";

/**
 * Host-stack bundling for the hosted preview. Mother-component sources and the
 * generated mount runtime are served from an in-memory map; the only files read
 * from disk are allowlisted npm runtimes inside node_modules. Everything else is
 * blocked, so the virtual sandbox stays closed (no `resolveDir: process.cwd()`).
 */
export interface HostBundleModule {
  contents: string;
  loader: esbuild.Loader;
}

export interface HostBundleInput {
  /** Keys are `uiux-host:runtime` or `uiux-vault:/<relative path>`. */
  modules: Map<string, HostBundleModule>;
  /** Component CSS (vault stylesheets, compiled Vue styles) appended to the page CSS. */
  css: string;
  /** Inline scripts placed in <head>, e.g. the Tailwind browser runtime. */
  inlineScripts: string[];
  /** Tailwind source (`@theme`, `@custom-variant`) read by the browser runtime, as `<style type="text/tailwindcss">`. */
  tailwindStyles?: string[];
  /**
   * Page color scheme. Some libraries key their dark palette off the document root
   * (`:root[data-theme="dark"]`, `.dark`), so a dark page marks `<html>` as well as each mount root.
   */
  scheme?: "light" | "dark";
}

export const HOST_RUNTIME_MODULE = "uiux-host:runtime";
export const VAULT_MODULE_PREFIX = "uiux-vault:/";

/** npm packages a mounted component may import. Package root -> import rewrite. */
const HOST_RUNTIME_PACKAGES = new Set([
  "react",
  "react-dom",
  "vue",
  "clsx",
  "tailwind-merge",
  "motion",
  "lucide-react",
  "@phosphor-icons/react",
  "radix-ui",
]);
const PACKAGE_ALIASES: Record<string, string> = { "framer-motion": "motion/react" };

export const HOST_BUILD_DEFINES: Record<string, string> = {
  "process.env.NODE_ENV": '"production"',
  __VUE_OPTIONS_API__: "true",
  __VUE_PROD_DEVTOOLS__: "false",
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
};

const HOST_NAMESPACE = "uiux-host";
const PROBE_SUFFIXES = ["", ".tsx", ".ts", ".jsx", ".js", ".vue", ".css", "/index.tsx", "/index.ts", "/index.js"];
const COMPOSER_SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

export function packageRoot(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0] ?? specifier;
}

export function isAllowedHostPackage(specifier: string): boolean {
  const root = packageRoot(specifier);
  return HOST_RUNTIME_PACKAGES.has(root) || root in PACKAGE_ALIASES;
}

function isBare(specifier: string): boolean {
  return !specifier.startsWith(".") && !specifier.startsWith("/") && !specifier.startsWith("@/") && !specifier.includes(":");
}

/** Resolve a relative or `@/` import between vault modules to a registered key. */
export function resolveVaultImport(importerKey: string, specifier: string, modules: Map<string, unknown>): string | undefined {
  const importerPath = importerKey.startsWith(VAULT_MODULE_PREFIX) ? importerKey.slice(VAULT_MODULE_PREFIX.length) : "";
  let joined: string;
  if (specifier.startsWith("@/")) joined = path.posix.normalize(specifier.slice(2));
  else if (specifier.startsWith(".")) joined = path.posix.normalize(path.posix.join(path.posix.dirname(importerPath), specifier));
  else return undefined;
  if (joined.startsWith("..") || path.posix.isAbsolute(joined)) return undefined;
  for (const suffix of PROBE_SUFFIXES) {
    const key = `${VAULT_MODULE_PREFIX}${joined}${suffix}`;
    if (modules.has(key)) return key;
  }
  return undefined;
}

function insideNodeModules(file: string): boolean {
  return file.split(/[\\/]/).includes("node_modules");
}

const VENDOR_FLAG = { uiuxHostResolve: true };

export function createHostStackPlugin(host: HostBundleInput, entry: string, vendorEdges?: VendorEdges): esbuild.Plugin {
  return {
    name: "uiux-host-stack",
    setup(build) {
      const blocked = (specifier: string, why: string) => ({
        errors: [{ text: `UIUX host sandbox blocked module "${specifier}": ${why}.` }],
      });

      const checkedFiles = new Set<string>(); // Recheck cached canonical paths once per build.
      const resolveVendor = async (specifier: string, kind: esbuild.ImportKind, resolveDir: string, edges?: VendorEdges) => {
        const key = JSON.stringify([resolveDir, kind, specifier]);
        const saved = edges?.get(key);
        if (saved) {
          if (checkedFiles.has(saved.path)) return saved;
          try {
            if (path.relative(realpathSync.native(saved.path), saved.path) === "" && insideNodeModules(saved.path)) {
              checkedFiles.add(saved.path);
              return saved;
            }
          } catch { /* Removed, replaced, or no longer accessible: resolve normally below. */ }
          edges?.delete(key);
        }
        const result = await build.resolve(specifier, { kind, resolveDir, pluginData: VENDOR_FLAG });
        if (result.errors.length > 0) return { errors: result.errors };
        if (result.external || !result.path || !insideNodeModules(result.path)) {
          return blocked(specifier, "resolved outside node_modules");
        }
        const verified = { path: result.path, namespace: result.namespace || "file", sideEffects: result.sideEffects };
        if (edges && verified.namespace === "file") {
          edges.set(key, verified);
          checkedFiles.add(verified.path);
        }
        return verified;
      };

      build.onResolve({ filter: /.*/ }, async (args) => {
        if ((args.pluginData as { uiuxHostResolve?: boolean } | undefined)?.uiuxHostResolve) return undefined;
        if (args.path === entry) return undefined;

        // Imports made by an allowlisted vendor file keep normal node resolution,
        // but must stay inside node_modules.
        if (args.namespace === "file" && insideNodeModules(args.importer)) {
          return resolveVendor(args.path, args.kind, args.resolveDir, vendorEdges);
        }

        if (args.path === HOST_RUNTIME_MODULE || host.modules.has(args.path)) {
          return host.modules.has(args.path) ? { path: args.path, namespace: HOST_NAMESPACE } : blocked(args.path, "not registered");
        }
        if (args.namespace === HOST_NAMESPACE) {
          const key = resolveVaultImport(args.importer, args.path, host.modules);
          if (key) return { path: key, namespace: HOST_NAMESPACE };
        }
        if (isBare(args.path)) {
          if (!isAllowedHostPackage(args.path)) return blocked(args.path, "package is not on the host runtime allowlist");
          const root = packageRoot(args.path);
          const specifier = PACKAGE_ALIASES[root] ? `${PACKAGE_ALIASES[root]}${args.path.slice(root.length)}` : args.path;
          return resolveVendor(specifier, args.kind, COMPOSER_SRC_DIR);
        }
        return undefined;
      });

      build.onLoad({ filter: /.*/, namespace: HOST_NAMESPACE }, (args) => {
        const mod = host.modules.get(args.path);
        if (!mod) return { errors: [{ text: `UIUX host sandbox has no registered module "${args.path}".` }] };
        return { contents: mod.contents, loader: mod.loader, resolveDir: "/" };
      });
    },
  };
}
