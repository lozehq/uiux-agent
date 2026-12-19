import type {
  DesignTokenSystem,
  SynthesizedUiOutput,
} from "@uiux-agent/schema";
import * as esbuild from "esbuild";
import { sanitizeHtmlLang } from "./design-brief.js";
import { createHostStackPlugin, HOST_BUILD_DEFINES, HOST_RUNTIME_MODULE, type HostBundleInput } from "./host-bundle.js";
import { installedVendorGraph } from "./host-vendor-cache.js";
import { PREVIEW_PROVENANCE_ID, PREVIEW_PROVENANCE_RUNTIME } from "./preview-provenance.js";
import { scopePageCss } from "./plane-b/page-css-scope.js";

export type { HostBundleInput } from "./host-bundle.js";

export interface CompileHostedPreviewOptions {
  lang?: string;
  /**
   * Host-stack synthesis: extra virtual modules (mother component closure and
   * the generated mount runtime) plus allowlisted npm runtimes. Without it only
   * `virtual:/entry.ts` can be bundled.
   */
  host?: HostBundleInput;
}

export const HOSTED_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: https:",
  "font-src data:",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  "sandbox allow-scripts",
].join("; ");

export interface CompiledHostedBundle {
  html: string;
  js: string;
  css: string;
  htmlBytes: number;
  jsBytes: number;
  cssBytes: number;
  minified: boolean;
  format: "self-contained-html-iife";
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function serializeDesignTokenCss(tokens: DesignTokenSystem | null, selector = ":root"): string {
  if (!tokens) return "";
  const lines: string[] = [`${selector} {`];
  for (const [k, v] of Object.entries(tokens.cssRootVariables)) {
    const varName = k.startsWith("--") ? k : `--${k}`;
    lines.push(`  ${varName}: ${v};`);
  }
  for (const domainEntries of Object.values(tokens.domains)) {
    for (const entry of Object.values(domainEntries)) {
      if (entry.cssVar) {
        lines.push(`  ${entry.cssVar}: ${entry.value};`);
      }
    }
  }
  lines.push("}");
  return lines.join("\n");
}

function sandboxResetCss(scheme: "light" | "dark" = "dark"): string {
  const canvas = scheme === "light" ? "#f8fafc" : "#090b10";
  const text = scheme === "light" ? "#0f172a" : "#f5f7fb";
  return `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; min-height: 100%; font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); background: var(--surface-canvas, ${canvas}); color: var(--text-primary, ${text}); -webkit-font-smoothing: antialiased; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`;
}

/**
 * Level-1 Anti-Leak Packager:
 * Compiles, tree-shakes, strips comments/metadata, and minifies the synthesized
 * TypeScript interactive app + CSS via esbuild into a self-contained HTML5 IIFE
 * runtime bundle. Mother-component source code and vault internals never leave
 * the cloud.
 */
export async function compileHostedPreviewBundle(
  output: SynthesizedUiOutput,
  tokens: DesignTokenSystem | null,
  options?: CompileHostedPreviewOptions,
): Promise<CompiledHostedBundle> {
  const host = options?.host;
  const safeLang = sanitizeHtmlLang(options?.lang) ?? "zh-CN";
  const hasHostRuntime = host?.modules.has(HOST_RUNTIME_MODULE);
  const entryTs = `
${hasHostRuntime ? `import * as __uiuxPreviewHost from ${JSON.stringify(HOST_RUNTIME_MODULE)};` : ""}
${output.appModuleTs}

{
  const __uiuxRoot = document.getElementById("uiux-app");
  const __uiuxInspector = document.getElementById(${JSON.stringify(PREVIEW_PROVENANCE_ID)});
  if (__uiuxRoot && typeof mountApp === "function") {
    try {
      mountApp(__uiuxRoot);
    } finally {
      (${PREVIEW_PROVENANCE_RUNTIME})(__uiuxInspector, __uiuxRoot, ${hasHostRuntime ? "__uiuxPreviewHost.readPreviewMount" : "undefined"}, ${JSON.stringify(safeLang)});
    }
  }
}
`;

  const virtualEntry = "virtual:/entry.ts";
  const virtualNamespace = "uiux-virtual";
  const virtualFiles = new Map([[virtualEntry, entryTs]]);

  const jsOptions = {
    entryPoints: [virtualEntry],
    bundle: true,
    write: false,
    format: "iife",
    target: ["es2022"],
    minify: true,
    legalComments: "none",
    drop: ["debugger"],
    logLevel: "silent",
    ...(host ? { platform: "browser" as const, jsx: "automatic" as const, define: HOST_BUILD_DEFINES } : {}),
  } satisfies esbuild.BuildOptions;
  // Reuse only vendor resolution. esbuild still reads, compiles and tree-shakes the actual imports of this page.
  const vendorEdges = host && installedVendorGraph.forBuild(
    JSON.stringify([esbuild.version, jsOptions, process.cwd(), process.env.NODE_PATH]),
  );
  const jsResult = await esbuild.build({
    ...jsOptions,
    plugins: [
      ...(host ? [createHostStackPlugin(host, virtualEntry, vendorEdges)] : []),
      {
        name: "uiux-virtual-filesystem",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            // A host-stack vendor lookup already passed the host allowlist.
            if ((args.pluginData as { uiuxHostResolve?: boolean } | undefined)?.uiuxHostResolve) return undefined;
            if (virtualFiles.has(args.path)) {
              return { path: args.path, namespace: virtualNamespace };
            }
            return {
              errors: [
                {
                  text: `UIUX virtual sandbox blocked module "${args.path}". Only ${virtualEntry} is allowlisted.`,
                },
              ],
            };
          });
          build.onLoad({ filter: /.*/, namespace: virtualNamespace }, (args) => {
            const contents = virtualFiles.get(args.path);
            if (contents === undefined) {
              return {
                errors: [
                  {
                    text: `UIUX virtual sandbox has no registered file "${args.path}".`,
                  },
                ],
              };
            }
            return { contents, loader: "ts", resolveDir: "/" };
          });
        },
      },
    ],
  });

  const compiledJs = jsResult.outputFiles?.[0]?.text ?? "";
  if (!compiledJs.trim()) {
    throw new Error("esbuild produced an empty JavaScript bundle.");
  }

  const combinedCss = [
    serializeDesignTokenCss(tokens),
    sandboxResetCss(host?.scheme),
    // Spec 17: in host mode page CSS is rewritten so it never matches on or inside a mount.
    host ? scopePageCss(output.css, { root: "#uiux-app" }) : output.css,
    host?.css ?? "",
  ]
    .filter(Boolean)
    .join("\n");

  const cssResult = await esbuild.transform(combinedCss, {
    loader: "css",
    minify: true,
    legalComments: "none",
  });
  const compiledCss = cssResult.code;

  // Prevent closing-tag breakout inside inline <script>/<style> (case-insensitive)
  const safeJs = compiledJs.replace(/<\/script/gi, "<\\/script");
  const safeCss = compiledCss.replace(/<\/style/gi, "<\\/style");
  const tailwindStyles = (host?.tailwindStyles ?? [])
    .map((sheet) => `\n  <style type="text/tailwindcss">${sheet.replace(/<\/style/gi, "<\\/style")}</style>`)
    .join("");
  const headScripts = tailwindStyles + (host?.inlineScripts ?? [])
    .map((script) => `\n  <script>${script.replace(/<\/script/gi, "<\\/script")}</script>`)
    .join("");

  const html = `<!doctype html>
<html lang="${safeLang}"${host?.scheme === "dark" ? ' class="dark" data-theme="dark"' : ""}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${HOSTED_PREVIEW_CSP}" />
  <title>${escapeHtml(output.title)}</title>
  <style>${safeCss}</style>${headScripts}
</head>
<body>
  <div id="uiux-app"></div>
  <div id="${PREVIEW_PROVENANCE_ID}"></div>
  <script>${safeJs}</script>
</body>
</html>`;

  return {
    html,
    js: compiledJs,
    css: compiledCss,
    htmlBytes: Buffer.byteLength(html, "utf8"),
    jsBytes: Buffer.byteLength(compiledJs, "utf8"),
    cssBytes: Buffer.byteLength(compiledCss, "utf8"),
    minified: true,
    format: "self-contained-html-iife",
  };
}
