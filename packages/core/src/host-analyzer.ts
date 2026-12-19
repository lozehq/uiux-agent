import type {
  ComponentFramework,
  HostStackProfile,
  HostStackSummary,
  StyleSystem,
} from "@uiux-agent/schema";
import { HostStackProfileSchema } from "@uiux-agent/schema";

/**
 * Packages the cloud may ever treat as "available on the host". The profile's
 * allowedExternalPackages is the host's own dependencies intersected with this.
 *
 * Kept strictly aligned with `packages/composer`'s `HOST_RUNTIME_PACKAGES` +
 * `PACKAGE_ALIASES` + `"tailwindcss"`.
 */
export const HOST_PACKAGE_ALLOWLIST: readonly string[] = [
  "react",
  "react-dom",
  "vue",
  "lucide-react",
  "@phosphor-icons/react",
  "radix-ui",
  "motion",
  "framer-motion",
  "clsx",
  "tailwind-merge",
  "tailwindcss",
];

const REACT_PACKAGES = ["react", "react-dom", "next", "@remix-run/react"];
const VUE_PACKAGES = ["vue", "nuxt"];
const WEB_COMPONENT_PACKAGES = ["lit", "@stencil/core"];

function metaFramework(deps: Set<string>): HostStackProfile["metaFramework"] {
  if (deps.has("next")) return "next";
  if (deps.has("nuxt")) return "nuxt";
  if (deps.has("@remix-run/react")) return "remix";
  if (deps.has("astro")) return "astro";
  if (deps.has("vite")) return "vite";
  return "none";
}

function detectFramework(
  deps: Set<string>,
  meta: HostStackProfile["metaFramework"],
  warnings: string[],
): { framework: ComponentFramework; evidence: string } | null {
  const react = REACT_PACKAGES.filter((name) => deps.has(name));
  const vue = VUE_PACKAGES.filter((name) => deps.has(name));
  const wc = WEB_COMPONENT_PACKAGES.filter((name) => deps.has(name));
  if (react.length > 0 && vue.length > 0) {
    if (meta === "nuxt") return { framework: "vue-sfc", evidence: `Both React and Vue are installed; nuxt decides Vue (${vue.join(", ")}).` };
    if (meta !== "next" && meta !== "remix") {
      warnings.push("Both React and Vue are installed and no meta framework decides; React was chosen.");
    }
    return { framework: "react-tsx", evidence: `Both React and Vue are installed; chose React (${react.join(", ")}).` };
  }
  if (react.length > 0) return { framework: "react-tsx", evidence: `Host depends on ${react.join(", ")}.` };
  if (vue.length > 0) return { framework: "vue-sfc", evidence: `Host depends on ${vue.join(", ")}.` };
  if (wc.length > 0) return { framework: "web-component", evidence: `Host depends on ${wc.join(", ")}.` };
  return null;
}

function detectStyleSystem(deps: Set<string>): StyleSystem | undefined {
  if (deps.has("tailwindcss") || deps.has("@tailwindcss/vite") || deps.has("@tailwindcss/postcss")) return "tailwind";
  if (deps.has("sass") || deps.has("sass-embedded")) return "scss";
  return undefined;
}

/**
 * DISC: normalize a sanitized host summary into a HostStackProfile.
 * Pure and rule-based, no I/O. Returns undefined when the summary says nothing
 * about the stack, so requests without host context keep today's behaviour.
 */
export function resolveHostStackProfile(summary: HostStackSummary | undefined): HostStackProfile | undefined {
  if (!summary) return undefined;
  const deps = new Set(Object.keys(summary.dependencies ?? {}));
  const warnings: string[] = [];
  const meta = metaFramework(deps);
  const detected = detectFramework(deps, meta, warnings);

  let framework: ComponentFramework;
  let source: HostStackProfile["source"];
  let evidence: string;
  if (summary.framework) {
    framework = summary.framework;
    source = "explicit";
    evidence = `Caller set framework ${summary.framework}.`;
    if (detected && detected.framework !== summary.framework) {
      warnings.push(`Explicit framework ${summary.framework} overrides dependencies that suggest ${detected.framework}.`);
    }
  } else if (detected) {
    framework = detected.framework;
    source = "dependencies";
    evidence = detected.evidence;
  } else if (deps.size > 0) {
    framework = "html-css-js";
    source = "dependencies";
    evidence = "No React, Vue or web-component package among the host dependencies.";
  } else {
    return undefined;
  }

  const styleSystem = summary.styleSystem ?? detectStyleSystem(deps);
  return HostStackProfileSchema.parse({
    profileVersion: "1.0",
    framework,
    ...(styleSystem ? { styleSystem } : {}),
    metaFramework: meta,
    typescript: summary.typescript ?? deps.has("typescript"),
    allowedExternalPackages: HOST_PACKAGE_ALLOWLIST.filter((name) => deps.has(name)),
    source,
    evidence: evidence.slice(0, 200),
    warnings: warnings.slice(0, 20),
  });
}
