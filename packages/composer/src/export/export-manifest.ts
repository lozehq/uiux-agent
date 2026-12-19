import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { ComponentFramework, GenerateUiRequest } from "@uiux-agent/schema";
import { EXPORT_ROOT, type ExportComponent, type ExportFile } from "./export-types.js";

/**
 * Dependency list and third-party notices for a Level-2 host export. Both are
 * server text: package names and versions, license names, upstream links and
 * the license text stored at ingest. The private repo name, extension guide
 * and other provenance fields are never copied.
 */
const PAGE_PACKAGES: Partial<Record<ComponentFramework, Record<string, string>>> = {
  "react-tsx": { react: ">=18" },
  "vue-sfc": { vue: "^3.3" },
};
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const SAFE_URL = /^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9._~%!$&'()*+,;=:@/-]*)?$/;

export interface ExportDependencies {
  dependencies: Record<string, string>;
  missingDependencies: string[];
}

export function exportDependencies(
  framework: ComponentFramework,
  packages: Set<string>,
  closure: PrivateBundleClosure,
  componentIds: string[],
  request: GenerateUiRequest,
): ExportDependencies {
  const declared: Record<string, string> = { ...closure.mergedExternalDeps };
  for (const record of closure.components) {
    if (componentIds.includes(record.id)) Object.assign(declared, record.externalDeps);
  }
  const host = request.hostStack?.dependencies ?? {};
  const dependencies: Record<string, string> = {};
  for (const [name, version] of Object.entries(PAGE_PACKAGES[framework] ?? {})) dependencies[name] = host[name] ?? version;
  for (const name of [...packages].sort()) {
    if (!PACKAGE_NAME.test(name)) continue;
    // The host's own range wins: the export runs inside the host project.
    const version = host[name] ?? declared[name] ?? "*";
    dependencies[name] = version.slice(0, 60);
  }
  const missingDependencies = Object.keys(dependencies).filter((name) => !Object.hasOwn(host, name)).slice(0, 40);
  return { dependencies, missingDependencies };
}

function safeUrl(url: string | undefined): string | undefined {
  return url && SAFE_URL.test(url) && url.length <= 300 ? url : undefined;
}

/** Setup note for a package whose components style themselves with Tailwind utility classes. */
export const TAILWIND_SETUP_NOTE = [
  "## Styling setup",
  "",
  "Some components in this export style themselves with Tailwind CSS utility classes. Your project needs Tailwind CSS v4 set up, and its stylesheet must scan this folder, for example with `@source \"./uiux-export\";` next to `@import \"tailwindcss\";`. Without it those components render unstyled. page.css holds the page's own styles and the design tokens and needs no build step.",
  "",
  "tailwind-theme.css maps the color names those classes use (such as `text-muted-foreground` or `border-border`) to the page's design tokens and makes `dark:` classes follow the `dark` class on each component's root. Import it in the same stylesheet, after `@import \"tailwindcss\";`.",
  "",
].join("\n");

/** Setup note for a dark page: some libraries read their dark palette from the document root only. */
export const DARK_PAGE_NOTE = [
  "## Dark page",
  "",
  "This page uses its components' dark themes. Each component root already carries the `dark` class and `data-theme=\"dark\"`, but some components read the theme from the document root, so also put `class=\"dark\" data-theme=\"dark\"` on your `<html>` element.",
  "",
].join("\n");

export function buildNoticesFile(
  components: ExportComponent[],
  closure: PrivateBundleClosure,
  options: { requiresTailwind?: boolean; darkPage?: boolean } = {},
): ExportFile {
  const sections = components.map((component) => {
    const record = closure.components.find((item) => item.id === component.componentId);
    const provenance = record?.provenance;
    const upstream = safeUrl(provenance?.upstreamUrl);
    const lines = [
      `## ${component.componentId}`,
      "",
      `- License: ${component.license}`,
      ...(upstream ? [`- Upstream: ${upstream}`] : []),
      `- Files: ${component.files.length > 0 ? component.files.map((file) => file.slice(EXPORT_ROOT.length + 1)).join(", ") : "inlined into the page"}`,
      "",
    ];
    if (provenance?.licenseText) {
      lines.push("```text", provenance.licenseText.replaceAll("```", "'''"), "```", "");
    } else if (component.license !== "internal") {
      lines.push("The license text was not stored with this component. See the upstream project for the full text and copyright notice.", "");
    }
    return lines.join("\n");
  });
  const contents = [
    "# Third-party notices",
    "",
    "This export contains component source code under the licenses listed below. Keep this file with the code.",
    "",
    ...(options.requiresTailwind ? [TAILWIND_SETUP_NOTE] : []),
    ...(options.darkPage ? [DARK_PAGE_NOTE] : []),
    ...sections,
  ].join("\n");
  return { path: `${EXPORT_ROOT}/THIRD_PARTY_NOTICES.md`, contents, kind: "notice" };
}
