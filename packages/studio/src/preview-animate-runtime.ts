import path from "node:path";
import * as esbuild from "esbuild";
import type { VendorAsset } from "./vendor-bundler.js";

const animateVersion = "2.4.6";
const motionVersion = "14.14.0";

const animateExports = {
  icons: ["IconPathStyle", "IconWrapper", "getVariants", "pathClassName", "useAnimateIconContext"],
  "utils/motion": ["ReducedMotionConfig", "blur", "ease", "motionTokens", "useShouldReduceMotion", "useTempoTransition"],
  "utils/use-page-visible": ["usePageVisible"],
  "utils/strict-context": ["getStrictContext"],
  "primitives/slot": ["Slot"],
  "primitives/buttons/button": ["Button"],
  "primitives/github-stars": ["GithubStars", "GithubStarsIcon", "GithubStarsLogo", "GithubStarsNumber", "GithubStarsParticles"],
} as const;

/** Only the audited browser subpaths are published; build aliases are not public imports. */
export const animateVendorEntries = [
  ...Object.keys(animateExports).map(subpath => ({
    packageName: "@animate-ui/react", version: animateVersion,
    moduleId: `@animate-ui/react/${subpath}`,
    versionedId: `@animate-ui/react@${animateVersion}/${subpath}`,
    name: `animate-${subpath.replaceAll("/", "-")}`,
  })),
  ...["react", "react-animate-view"].map(subpath => ({
    packageName: "motion", version: motionVersion,
    moduleId: `motion-v14/${subpath}`,
    versionedId: `motion@${motionVersion}/${subpath}`,
    name: `motion-14-${subpath}`,
  })),
];

/** Called only for imports authored in the Animate UI preview graph. */
export function animateMotionImport(specifier: string): string | undefined {
  if (["motion/react", "motion/react-client", "motion", "framer-motion"].includes(specifier)) {
    return `motion@${motionVersion}/react`;
  }
  return specifier === "motion/react-animate-view" ? `motion@${motionVersion}/react-animate-view` : undefined;
}

/** Keep Motion 14 private to this subgraph, with React supplied by the existing import map. */
export async function buildAnimateVendors(resolveDir: string): Promise<Map<string, VendorAsset>> {
  const entries: Record<string, string> = Object.fromEntries(Object.entries(animateExports).map(([subpath, names]) => [
    `animate-${subpath.replaceAll("/", "-")}`,
    `export { ${names.join(", ")} } from ${JSON.stringify(`@animate-ui/react/${subpath}`)};`,
  ]));
  entries["motion-14-react"] = 'export * from "motion-v14/react";';
  entries["motion-14-react-animate-view"] = 'export { AnimateView } from "motion-v14/react-animate-view";';

  const result = await esbuild.build({
    entryPoints: Object.fromEntries(Object.keys(entries).map(name => [name, `animate-entry:${name}`])),
    bundle: true, splitting: true, write: false, format: "esm", platform: "browser",
    target: ["es2022"], minify: true, outdir: "animate-vendor-out", entryNames: "[name]",
    chunkNames: "chunk-[hash]", outExtension: { ".js": ".mjs" },
    external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "studio-animate-runtime",
      setup(build) {
        build.onResolve({ filter: /^animate-entry:/ }, args => ({
          path: args.path.slice("animate-entry:".length), namespace: "animate-entry",
        }));
        build.onLoad({ filter: /.*/, namespace: "animate-entry" }, args => ({
          contents: entries[args.path]!, loader: "js", resolveDir,
        }));
        build.onResolve({ filter: /^motion(?:\/.*)?$/ }, args =>
          build.resolve(`motion-v14${args.path.slice("motion".length)}`, { resolveDir, kind: args.kind }));
      },
    }],
  });
  return new Map(result.outputFiles.map(file => [path.basename(file.path), {
    code: file.text, contentType: "application/javascript; charset=utf-8",
  }]));
}
