import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";
import { getLocalPreviewVendorEntry, previewVendorEntries } from "./preview-vendor-entries.js";
import { loadPrebuiltVendors } from "./prebuilt-vendors.js";
import { previewIconExports } from "./preview-icon-exports.js";
import { buildAnimateVendors } from "./preview-animate-runtime.js";
import { buildMarkdownVendors } from "./preview-markdown-runtime.js";
import { buildAdditionalIcons } from "./preview-additional-icons.js";

const require = createRequire(import.meta.url);

export interface VendorAsset {
  code: string;
  contentType: string;
}

const ESM_SH_EXTERNALS =
  "react,react-dom,react/jsx-runtime,lucide-react,motion/react,framer-motion";

const PREVIOUS_NPM_CACHE_TAGS = ["v4", "v3"] as const;
export const VENDOR_CACHE_TAG = "v5";
export const NPM_PROXY_PREFIX = `/vendor/npm-${VENDOR_CACHE_TAG}/`;

function vendorUrl(file: string): string {
  return `/vendor/${file}?v=${VENDOR_CACHE_TAG}`;
}

function browserPackageEntries(packageName: string, prefix: string) {
  const manifestPath = require.resolve(`${packageName}/package.json`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    version: string;
    exports: Record<string, { import?: string; default?: string } | string | null>;
  };
  const subpaths: string[] = [];
  for (const [key, target] of Object.entries(manifest.exports)) {
    if (key === "./*" && typeof target === "object" && target?.import?.endsWith("/*.mjs")) {
      const directory = path.resolve(path.dirname(manifestPath), path.dirname(target.import));
      for (const file of readdirSync(directory)) {
        if (/^[\w-]+\.mjs$/.test(file)) subpaths.push(file.slice(0, -4));
      }
    } else if (target && key !== "./testing" && /^(?:\.|\.\/[\w-]+)$/.test(key)) {
      subpaths.push(key === "." ? "" : key.slice(2));
    }
  }
  return [...new Set(subpaths)].map((subpath) => {
    const suffix = subpath ? `/${subpath}` : "";
    return {
      moduleId: packageName + suffix,
      versionedId: `${packageName}@${manifest.version}${suffix}`,
      name: subpath ? `${prefix}-${subpath}` : prefix,
    };
  });
}

// One graph keeps collection contexts and SDK renderers shared across subpath imports.
const sharedEntries = [
  ...browserPackageEntries("react-aria-components", "react-aria-components"),
  ...browserPackageEntries("@ui-sdk/react", "ui-sdk-react"),
  ...browserPackageEntries("@ui-sdk/core", "ui-sdk-core"),
  { moduleId: "@assistant-ui/react", versionedId: "@assistant-ui/react@0.15.37", name: "assistant-ui-react" },
];
const sharedVendorUrls = new Map(sharedEntries.flatMap(({ moduleId, versionedId, name }) => [
  [moduleId, vendorUrl(`${name}.mjs`)],
  [versionedId, vendorUrl(`${name}.mjs`)],
]));

export function getSharedBrowserVendorUrl(specifier: string): string | undefined {
  return sharedVendorUrls.get(specifier);
}

export function getLocalPreviewVendorUrl(specifier: string, dependencies?: readonly string[]): string | undefined {
  const entry = getLocalPreviewVendorEntry(specifier, dependencies);
  return entry && vendorUrl(entry.name + ".mjs");
}

/**
 * Rewrites jsDelivr `/npm/...` module imports so that core React / Motion / Lucide /
 * Tailwind utility packages ALWAYS resolve to our local singleton bundles (guaranteeing
 * ONE React runtime instance across the entire preview iframe), while all other sub-packages
 * flow through our versioned, disk-cached npm proxy.
 */
export function mapJsdelivrNpmPath(rawPath: string): string {
  const rest = rawPath.startsWith("/npm/") ? rawPath.slice(5) : rawPath;
  if (/^react(?:@[^/]+)?\/jsx-(?:dev-)?runtime(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("react-jsx-runtime.mjs");
  }
  if (/^react(?:@[^/]+)?(?:\/index(?:\.m?js)?)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("react.mjs");
  }
  if (/^react-dom(?:@[^/]+)?\/client(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("react-dom-client.mjs");
  }
  if (/^react-dom(?:@[^/]+)?(?:\/index(?:\.m?js)?)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("react-dom.mjs");
  }
  if (/^lucide-react(?:@[^/]+)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("lucide-react.mjs");
  }
  if (/^clsx(?:@[^/]+)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("clsx.mjs");
  }
  if (/^tailwind-merge(?:@[^/]+)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("tailwind-merge.mjs");
  }
  if (/^class-variance-authority(?:@[^/]+)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("cva.mjs");
  }
  if (/^(?:motion|framer-motion)(?:@[^/]+)?(?:\/react)?(?:\/\+esm)?$/i.test(rest)) {
    return vendorUrl("motion-react.mjs");
  }
  return `${NPM_PROXY_PREFIX}${rest}`;
}

function rewriteJsdelivrModule(code: string): string {
  return code.replace(
    /((?:from|import\s*\(|import)\s*["'])(\/npm\/[^"']+)(["'])/g,
    (_full, prefix: string, rawPath: string, quote: string) =>
      `${prefix}${mapJsdelivrNpmPath(rawPath)}${quote}`,
  );
}

function rewriteEsmShModule(code: string): string {
  return code.replace(
    /((?:from|import\s*\(|import)\s*["'])(\/[^/"'][^"']*)(["'])/g,
    (_full, prefix: string, rawPath: string, quote: string) => {
      if (/^\/(?:v\d+\/)?react@[^/]+\/.*jsx-(?:dev-)?runtime/i.test(rawPath)) {
        return `${prefix}${vendorUrl("react-jsx-runtime.mjs")}${quote}`;
      }
      if (/^\/(?:v\d+\/)?react@[^/]+(?:\/[^"']*)?$/i.test(rawPath)) {
        return `${prefix}${vendorUrl("react.mjs")}${quote}`;
      }
      if (/^\/(?:v\d+\/)?react-dom@[^/]+\/.*client/i.test(rawPath)) {
        return `${prefix}${vendorUrl("react-dom-client.mjs")}${quote}`;
      }
      if (/^\/(?:v\d+\/)?react-dom@[^/]+(?:\/[^"']*)?$/i.test(rawPath)) {
        return `${prefix}${vendorUrl("react-dom.mjs")}${quote}`;
      }
      return `${prefix}https://esm.sh${rawPath}${quote}`;
    },
  );
}

/**
 * Generates clean browser-loadable ESM singletons for core UI packages
 * (`react`, `react-dom`, `react-dom/client`, `react/jsx-runtime`, `lucide-react`,
 * `motion/react`, `clsx`, `tailwind-merge`, `class-variance-authority`) using ONE
 * unified code-split esbuild graph (`splitting: true`).
 *
 * Because all 9 entries share the same esbuild module graph, `react` and `react-dom`
 * are hoisted into shared `chunk-*.mjs` modules with ZERO CommonJS `require()` shims,
 * ZERO circular self-imports, and ONE guaranteed React singleton instance across both
 * local components and third-party packages served via `/vendor/npm/*`.
 */
export class VendorBundleManager {
  private readonly cache = new Map<string, VendorAsset>();
  private readonly npmMemCache = new Map<string, VendorAsset>();
  private readonly npmInflight = new Map<string, Promise<VendorAsset | null>>();
  private readonly cacheDir: string;
  private readonly npmCacheDir: string;
  private initPromise: Promise<void> | null = null;
  private readonly resolveDir: string;

  constructor(
    styleLibDir: string,
    resolveDir: string,
    private readonly prebuiltDigest?: string,
  ) {
    this.cacheDir = path.join(styleLibDir, ".cache");
    this.npmCacheDir = path.join(this.cacheDir, `npm-${VENDOR_CACHE_TAG}`);
    this.resolveDir = resolveDir;
  }

  public async ensureReady(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.initializeVendors();
    }
    await this.initPromise;
  }

  private async initializeVendors(): Promise<void> {
    if (this.prebuiltDigest === undefined) {
      return this.buildAllCoreVendors();
    }
    // Fail closed when an explicitly configured release artifact is missing
    // or corrupt. Never silently trigger a memory-intensive production build.
    const assets = await loadPrebuiltVendors(this.resolveDir, this.prebuiltDigest, VENDOR_CACHE_TAG);
    for (const [name, asset] of assets) this.cache.set(name, asset);
  }

  public getAsset(name: string): VendorAsset | null {
    return this.cache.get(name) ?? null;
  }

  public listAssetNames(): string[] {
    return Array.from(this.cache.keys());
  }

  private buildCjsReexportSource(
    moduleId: string,
    extraAliases: Record<string, string> = {},
  ): string {
    const mod = require(moduleId) as Record<string, unknown>;
    const namedExports = Object.keys(mod).filter(
      (k) =>
        k !== "default" &&
        k !== "__esModule" &&
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k),
    );
    const seen = new Set(namedExports);
    const aliasLines = Object.entries(extraAliases)
      .filter(([alias]) => !seen.has(alias))
      .map(
        ([alias, targetKey]) =>
          `export const ${alias} = __mod[${JSON.stringify(targetKey)}];`,
      );

    return [
      `import * as __ns from ${JSON.stringify(moduleId)};`,
      `const __mod = (__ns && typeof __ns.default === "object" && __ns.default !== null) ? __ns.default : __ns;`,
      `export default __mod;`,
      ...namedExports.map(
        (k) => `export const ${k} = __mod[${JSON.stringify(k)}];`,
      ),
      ...aliasLines,
    ].join("\n");
  }

  private async buildAllCoreVendors(): Promise<void> {
    const jsType = "application/javascript; charset=utf-8";

    const virtualEntries: Record<string, string> = {
      react: this.buildCjsReexportSource("react"),
      "react-dom": this.buildCjsReexportSource("react-dom"),
      "react-dom-client": this.buildCjsReexportSource("react-dom/client"),
      "react-jsx-runtime": this.buildCjsReexportSource("react/jsx-runtime", {
        jsxDEV: "jsx",
      }),
      clsx: `export * from "clsx"; export { default } from "clsx";`,
      "tailwind-merge": `export * from "tailwind-merge";`,
      cva: `export * from "class-variance-authority";`,
      "lucide-react":
        `export * from "lucide-react";\n` +
        `export {\n` +
        `  FileVideo as FilePlay,\n` +
        `  Fingerprint as FingerprintPattern,\n` +
        `  FileCode as FileBracesIcon,\n` +
        `  Cloud as CloudCheckIcon,\n` +
        `  CircleHelp as CircleQuestionMarkIcon,\n` +
        `} from "lucide-react";`,
      "motion-react": `export * from "motion/react";`,
      // Vue and its installed widgets must use the same runtime for providers and injection.
      vue: `export * from "vue";`,
    };
    for (const { moduleId, name } of [...sharedEntries, ...previewVendorEntries]) {
      const icons = previewIconExports[moduleId];
      virtualEntries[name] = icons
        ? `export { ${icons.join(", ")} } from ${JSON.stringify(moduleId)};`
        : `export * from ${JSON.stringify(moduleId)};`;
    }
    // The registry still consumes the original CSS3 icon removed in react-icons 5.7.
    virtualEntries["react-icons-si"] += '\nexport { SiCss3 } from "react-icons-legacy/si";';
    virtualEntries["embla-carousel-react"] = 'export { default } from "embla-carousel-react";';
    virtualEntries["embla-carousel-autoplay"] = 'export { default } from "embla-carousel-autoplay";';
    const plopCss = readFileSync(path.join(this.resolveDir, "node_modules/@plop-ui/react/dist/styles.css"), "utf8");
    virtualEntries["plop-ui-react"] =
      `if (typeof document !== "undefined" && !document.getElementById("studio-plop-ui-styles")) {\n` +
      `  const style = document.createElement("style"); style.id = "studio-plop-ui-styles";\n` +
      `  style.textContent = ${JSON.stringify(plopCss)}; document.head.appendChild(style);\n` +
      `}\n` +
      `export * from "@plop-ui/react";`;
    const xyflowCss = readFileSync(path.join(this.resolveDir, "node_modules/@xyflow/react/dist/style.css"), "utf8");
    virtualEntries["xyflow-react"] =
      `if (typeof document !== "undefined" && !document.getElementById("studio-xyflow-styles")) {\n` +
      `  const style = document.createElement("style"); style.id = "studio-xyflow-styles";\n` +
      `  style.textContent = ${JSON.stringify(xyflowCss)}; document.head.appendChild(style);\n` +
      `}\n` +
      `export * from "@xyflow/react";`;
    const lenisCss = readFileSync(path.join(this.resolveDir, "node_modules/lenis/dist/lenis.css"), "utf8");
    virtualEntries["lenis"] =
      `if (typeof document !== "undefined" && !document.getElementById("studio-lenis-styles")) {\n` +
      `  const style = document.createElement("style"); style.id = "studio-lenis-styles";\n` +
      `  style.textContent = ${JSON.stringify(lenisCss)}; document.head.appendChild(style);\n` +
      `}\n` +
      `export * from "lenis"; export { default } from "lenis";`;
    virtualEntries["lenis-react"] = 'export * from "lenis/react"; export { default } from "lenis/react";';
    virtualEntries["tsparticles-react"] = 'export * from "@tsparticles/react"; export { default } from "@tsparticles/react";';
    virtualEntries["react-dom-server"] = this.buildCjsReexportSource("react-dom/server.browser");
    virtualEntries["cobe"] = 'export * from "cobe"; export { default } from "cobe";';
    virtualEntries["cobe-0-6-5"] = 'export * from "cobe-v0"; export { default } from "cobe-v0";';
    virtualEntries["tunnel-rat"] = 'export * from "tunnel-rat"; export { default } from "tunnel-rat";';
    virtualEntries["react-use-measure"] = 'export { default } from "react-use-measure";';
    // Keep full upstream export contracts and plugin registration on the shared GSAP graph.
    for (const name of ["gsap", "gsap/ScrollTrigger", "gsap/SplitText", "gsap/ScrambleTextPlugin", "gsap/Draggable"]) {
      virtualEntries[name.replaceAll("/", "-")] = `export * from "${name}"; export { default } from "${name}";`;
    }
    // Static consumers use default imports; lazy Matter.js consumers also
    // access Engine, Composite, MouseConstraint and Query on the namespace.
    virtualEntries["matter-js"] = this.buildCjsReexportSource("matter-js");
    virtualEntries["canvas-confetti"] = 'export { default, create } from "canvas-confetti";';
    virtualEntries["number-flow-react"] = 'export { default } from "@number-flow/react";';
    virtualEntries["react-qr-code"] = 'export { default, QRCode } from "react-qr-code";';
    // Re-export the hook, render-prop container, validators and card SVGs without
    // bundling the optional styled-components PaymentInputsWrapper.
    virtualEntries["react-payment-inputs"] =
      'import __rpiUtils from "react-payment-inputs/es/utils/index.js";\n' +
      'export { default as usePaymentInputs } from "react-payment-inputs/es/usePaymentInputs.js";\n' +
      'export { default as PaymentInputsContainer } from "react-payment-inputs/es/PaymentInputsContainer.js";\n' +
      'export const { getCardNumberError, getExpiryDateError, getCVCError, getZIPError } = __rpiUtils.validator;';
    virtualEntries["react-payment-inputs-images"] = 'export { default } from "react-payment-inputs/images";';
    virtualEntries["three-globe"] = 'export { default } from "three-globe";';
    // Only the audited browser-facing AI exports are needed by Studio previews.
    virtualEntries["ai-sdk-react"] = 'export { useChat } from "@ai-sdk/react";';
    virtualEntries["ai-sdk-core"] =
      'export { DefaultChatTransport, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";';
    virtualEntries["assistant-ui-react-markdown"] =
      'export { MarkdownTextPrimitive, memoizeMarkdownComponents, useIsMarkdownCodeBlock } from "@assistant-ui/react-markdown";';
    virtualEntries["assistant-ui-react-mcp"] =
      'export { McpAddFormPrimitive, McpManagerPrimitive, McpServerPrimitive } from "@assistant-ui/react-mcp";';
    virtualEntries["remark-gfm"] = 'export { default } from "remark-gfm";';
    virtualEntries["react-markdown"] = 'export { default } from "react-markdown";';
    // Native provider and component hooks must share the same router instance.
    virtualEntries["react-router"] = 'export { MemoryRouter, useLocation, useNavigate } from "react-router";';
    virtualEntries["tanstack-react-router"] =
      'export { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, Outlet, useRouter, useRouterState } from "@tanstack/react-router";';

    const entryPoints: Record<string, string> = {};
    for (const key of Object.keys(virtualEntries)) {
      entryPoints[key] = `vendor-entry:${key}`;
    }

    const resolveDir = this.resolveDir;
    const result = await esbuild.build({
      entryPoints,
      bundle: true,
      splitting: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: ["es2022"],
      minify: true,
      outdir: "vendor-virtual-out",
      entryNames: "[name]",
      chunkNames: "chunk-[hash]",
      outExtension: { ".js": ".mjs" },
      define: {
        "process.env.NODE_ENV": '"production"',
      },
      plugins: [
        {
          name: "uiux-vendor-virtual-entries",
          setup(build) {
            build.onResolve({ filter: /^vendor-entry:/ }, (args) => ({
              path: args.path.slice("vendor-entry:".length),
              namespace: "vendor-entry",
            }));
            build.onLoad({ filter: /.*/, namespace: "vendor-entry" }, (args) => ({
              contents: virtualEntries[args.path] ?? "",
              loader: "js",
              resolveDir,
            }));
          },
        },
      ],
    });

    for (const out of result.outputFiles ?? []) {
      const fileName = path.basename(out.path);
      this.cache.set(fileName, {
        code: out.text,
        contentType: jsType,
      });
    }

    for (const [name, asset] of await buildAnimateVendors(resolveDir)) {
      this.cache.set(name, asset);
    }
    for (const [name, asset] of await buildMarkdownVendors(resolveDir)) {
      this.cache.set(name, asset);
    }
    for (const [name, asset] of await buildAdditionalIcons(resolveDir)) {
      this.cache.set(name, asset);
    }

    // Read the pinned browser build from Studio's dependencies; cold boot never fetches it from CDN.
    this.cache.set("tailwindcss-browser.js", {
      code: readFileSync(require.resolve("@tailwindcss/browser"), "utf8"),
      contentType: jsType,
    });
  }

  /**
   * Proxies & persistently caches third-party ESM modules from jsDelivr (with esm.sh
   * fallback), deduplicating concurrent iframe requests and rewriting React/UI imports
   * to our local singleton bundles.
   */
  public async fetchCachedNpmModule(
    rawSubpath: string,
  ): Promise<VendorAsset | null> {
    const cleaned = rawSubpath.replace(/^\/+/, "");
    if (!cleaned || cleaned.includes("..") || cleaned.includes("\\")) {
      return null;
    }

    const memHit = this.npmMemCache.get(cleaned);
    if (memHit) return memHit;

    mkdirSync(this.npmCacheDir, { recursive: true });
    const hash = createHash("sha256").update(cleaned).digest("hex");
    const diskPath = path.join(this.npmCacheDir, `${hash}.mjs`);
    // Change browser URLs when the shared module graph changes. Reuse the old
    // server-side CDN cache without letting a cached ESM import point at an old graph.
    const diskHit = [VENDOR_CACHE_TAG, ...PREVIOUS_NPM_CACHE_TAGS]
      .map((tag) => ({ tag, file: path.join(this.cacheDir, `npm-${tag}`, path.basename(diskPath)) }))
      .find(({ file }) => existsSync(file));
    if (diskHit) {
      let code = readFileSync(diskHit.file, "utf8");
      if (diskHit.tag !== VENDOR_CACHE_TAG) {
        code = code.replace(/\/vendor\/npm-v[34]\//g, NPM_PROXY_PREFIX)
          .replace(/(\/vendor\/[\w.-]+\.mjs\?v=)v[34]\b/g, (_, prefix: string) => prefix + VENDOR_CACHE_TAG);
      }
      const asset: VendorAsset = {
        code,
        contentType: "application/javascript; charset=utf-8",
      };
      this.npmMemCache.set(cleaned, asset);
      return asset;
    }

    const existingFlight = this.npmInflight.get(cleaned);
    if (existingFlight) return existingFlight;

    const flight = this.downloadAndCacheNpmModule(cleaned, diskPath).finally(
      () => {
        this.npmInflight.delete(cleaned);
      },
    );
    this.npmInflight.set(cleaned, flight);
    return flight;
  }

  private async downloadAndCacheNpmModule(
    cleaned: string,
    diskPath: string,
  ): Promise<VendorAsset | null> {
    const jsType = "application/javascript; charset=utf-8";
    const jsdelivrUrl = `https://cdn.jsdelivr.net/npm/${cleaned}`;

    // Primary: jsDelivr (+ 1 automatic retry on transient connection hiccup)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(jsdelivrUrl, {
          signal: AbortSignal.timeout(14000),
          headers: { accept: "application/javascript, text/javascript, */*" },
        });
        if (res.ok) {
          const rawCode = await res.text();
          if (rawCode.trim().length > 0 && !rawCode.trimStart().startsWith("<!")) {
            const rewritten = rewriteJsdelivrModule(rawCode);
            writeFileSync(diskPath, rewritten, "utf8");
            const asset: VendorAsset = { code: rewritten, contentType: jsType };
            this.npmMemCache.set(cleaned, asset);
            return asset;
          }
        }
        // Do not retry hard 404s
        if (res.status === 404 || res.status === 400) break;
      } catch {
        // Retry once
      }
    }

    // Secondary fallback: esm.sh for `/+esm` requests if jsDelivr lacked a subpath
    if (cleaned.endsWith("/+esm")) {
      const pkgSpec = cleaned.slice(0, -"/+esm".length);
      const esmUrl = `https://esm.sh/${pkgSpec}?external=${ESM_SH_EXTERNALS}`;
      try {
        const res = await fetch(esmUrl, {
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const rawCode = await res.text();
          if (rawCode.trim().length > 0 && !rawCode.trimStart().startsWith("<!")) {
            const rewritten = rewriteEsmShModule(rawCode);
            writeFileSync(diskPath, rewritten, "utf8");
            const asset: VendorAsset = { code: rewritten, contentType: jsType };
            this.npmMemCache.set(cleaned, asset);
            return asset;
          }
        }
      } catch {
        // Give up gracefully
      }
    }

    return null;
  }
}

export const PREVIEW_IMPORT_MAP = {
  // The cached Markdown renderer imports a separate Assistant UI React copy.
  // Scope this verified peer alias to Markdown so its message hooks see the host provider.
  scopes: {
    [`${NPM_PROXY_PREFIX}@assistant-ui/react-markdown/`]: {
      [`${NPM_PROXY_PREFIX}@assistant-ui/react@0.15.35/+esm`]: vendorUrl("assistant-ui-react.mjs"),
    },
  },
  imports: {
    react: vendorUrl("react.mjs"),
    "react-dom": vendorUrl("react-dom.mjs"),
    "react-dom/client": vendorUrl("react-dom-client.mjs"),
    "react/jsx-runtime": vendorUrl("react-jsx-runtime.mjs"),
    "react/jsx-dev-runtime": vendorUrl("react-jsx-runtime.mjs"),
    clsx: vendorUrl("clsx.mjs"),
    "tailwind-merge": vendorUrl("tailwind-merge.mjs"),
    "class-variance-authority": vendorUrl("cva.mjs"),
    "lucide-react": vendorUrl("lucide-react.mjs"),
    "motion/react": vendorUrl("motion-react.mjs"),
    "motion/react-client": vendorUrl("motion-react.mjs"),
    "framer-motion": vendorUrl("motion-react.mjs"),
    motion: vendorUrl("motion-react.mjs"),
    vue: vendorUrl("vue.mjs"),
  },
};
