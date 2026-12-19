import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { HostPackageNameSchema, type HostStackSummary, HostStackSummarySchema } from "@uiux-agent/schema";

/**
 * Host context collector (V4 DISC, client side). Reads only the host
 * `package.json` and checks whether a `tsconfig.json` exists. It never reads
 * business source, `.env` files, lockfiles or scripts, and it sends package
 * names and plain version ranges only: workspace, file, link, git and URL
 * specifiers become "*" so no local path or private registry address leaves
 * the machine.
 */

export interface CollectHostContextOptions {
  /** Explicit framework or style system override, passed through unchanged. */
  framework?: HostStackSummary["framework"];
  styleSystem?: HostStackSummary["styleSystem"];
}

const MAX_DEPENDENCIES = 400;
const MAX_VERSION_LENGTH = 60;
/** Plain semver ranges and dist-tags only: digits, letters, dots, operators, spaces. */
const PLAIN_RANGE = /^[\w.^~<>=*|+ -]+$/;
const LOCAL_SPECIFIER = /^(workspace|file|link|portal|patch|git|git\+\w+|github|npm|https?):/i;
/** Packages that decide the stack; kept first if the 400 cap applies. */
const STACK_SIGNALS = new Set([
  "react", "react-dom", "next", "@remix-run/react", "vue", "nuxt", "lit", "@stencil/core", "astro", "vite",
  "tailwindcss", "@tailwindcss/vite", "@tailwindcss/postcss", "sass", "sass-embedded", "typescript",
  "lucide-react", "motion", "framer-motion", "clsx", "tailwind-merge", "class-variance-authority",
]);

function sanitizeVersion(raw: unknown): string {
  if (typeof raw !== "string") return "*";
  const version = raw.trim();
  if (version.length === 0 || version.length > MAX_VERSION_LENGTH) return "*";
  if (LOCAL_SPECIFIER.test(version) || version.includes("/") || version.includes("\\")) return "*";
  return PLAIN_RANGE.test(version) ? version : "*";
}

function dependencyFields(manifest: Record<string, unknown>): Map<string, string> {
  const merged = new Map<string, string>();
  for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const) {
    const block = manifest[field];
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    for (const [name, version] of Object.entries(block as Record<string, unknown>)) {
      if (merged.has(name) || !HostPackageNameSchema.safeParse(name).success) continue;
      merged.set(name, sanitizeVersion(version));
    }
  }
  return merged;
}

function capDependencies(all: Map<string, string>): Record<string, string> {
  const names = [...all.keys()].sort((a, b) => Number(STACK_SIGNALS.has(b)) - Number(STACK_SIGNALS.has(a)) || a.localeCompare(b));
  const out: Record<string, string> = {};
  for (const name of names.slice(0, MAX_DEPENDENCIES)) out[name] = all.get(name)!;
  return out;
}

/** Build a HostStackSummary for `/v1/contexts/analyze` or a generate request's `hostStack`. */
export function collectHostContext(projectRoot: string, options: CollectHostContextOptions = {}): HostStackSummary {
  const manifestPath = path.join(projectRoot, "package.json");
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    const reason = error instanceof SyntaxError ? "is not valid JSON" : "could not be read";
    throw new Error(`The host package.json ${reason}.`);
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("The host package.json is not a JSON object.");
  }

  const dependencies = capDependencies(dependencyFields(manifest as Record<string, unknown>));
  const typescript = "typescript" in dependencies || existsSync(path.join(projectRoot, "tsconfig.json"));
  return HostStackSummarySchema.parse({
    dependencies,
    typescript,
    ...(options.framework ? { framework: options.framework } : {}),
    ...(options.styleSystem ? { styleSystem: options.styleSystem } : {}),
  });
}
