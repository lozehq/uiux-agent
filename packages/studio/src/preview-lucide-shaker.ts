import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const require = createRequire(import.meta.url);

/**
 * Compatibility aliases mirrored from `vendor-bundler.ts` so components referencing
 * Lucide v0.5x+ renamed icons still tree-shake cleanly without falling back to the 620KB bundle.
 */
const COMPAT_ICON_SLUGS: Record<string, string> = {
  FilePlay: "file-video",
  FingerprintPattern: "fingerprint",
  FileBracesIcon: "file-code",
  CloudCheckIcon: "cloud",
  CircleQuestionMarkIcon: "circle-help",
};

const KNOWN_LUCIDE_TYPES = new Set([
  "LucideIcon",
  "LucideProps",
  "IconNode",
  "SVGAttributes",
  "IconProps",
]);

const SPECIAL_RUNTIME_EXPORTS = new Set(["createLucideIcon", "Icon"]);

interface LucideIndex {
  esmDir: string;
  symbolToSlug: Map<string, string>;
}

let cachedIndex: LucideIndex | null | undefined;
const iconNodeCache = new Map<string, string | null>();

function getLucideIndex(): LucideIndex | null {
  if (cachedIndex !== undefined) return cachedIndex;
  try {
    const entryPath = require.resolve("lucide-react/dist/esm/lucide-react.js");
    const esmDir = path.dirname(entryPath);
    const indexSource = readFileSync(entryPath, "utf8");
    const symbolToSlug = new Map<string, string>(Object.entries(COMPAT_ICON_SLUGS));

    const re = /export\s*\{([^}]+)\}\s*from\s*['"]\.\/icons\/([a-z0-9-]+)\.js['"]/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(indexSource)) !== null) {
      const bindings = match[1]!;
      const slug = match[2]!;
      for (const part of bindings.split(",")) {
        const alias = /default\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(part)?.[1];
        if (alias) symbolToSlug.set(alias, slug);
      }
    }

    cachedIndex = symbolToSlug.size > 100 ? { esmDir, symbolToSlug } : null;
    return cachedIndex;
  } catch {
    cachedIndex = null;
    return null;
  }
}

function loadIconNodeJson(index: LucideIndex, slug: string): string | null {
  if (iconNodeCache.has(slug)) return iconNodeCache.get(slug) ?? null;
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  try {
    const iconFile = path.join(index.esmDir, "icons", `${slug}.js`);
    const source = readFileSync(iconFile, "utf8");
    const nodeMatch = /const\s+__iconNode\s*=\s*(\[[\s\S]*?\]);/.exec(source);
    if (!nodeMatch?.[1]) {
      iconNodeCache.set(slug, null);
      return null;
    }
    // Extract compact JS array literal directly; `esbuild` validates syntax when bundling.
    const nodeExpr = nodeMatch[1].trim();
    iconNodeCache.set(slug, nodeExpr);
    return nodeExpr;
  } catch {
    iconNodeCache.set(slug, null);
    return null;
  }
}

/**
 * Inspects a single TSX/JS module's static `lucide-react` declarations via the TypeScript
 * parser. Returns a sorted deduplicated list of runtime symbols when ALL runtime usages
 * can be safely satisfied by per-icon tree-shaking; returns `null` to fail closed back
 * to the full `/vendor/lucide-react.mjs` singleton whenever namespace/default/star/unknown
 * bindings appear.
 */
export function extractShakenLucideImports(
  sourceCode: string,
  filePath: string,
): string[] | null {
  if (!sourceCode.includes("lucide-react")) return null;
  const index = getLucideIndex();
  if (!index) return null;

  const scriptKind = /\.tsx$/i.test(filePath)
    ? ts.ScriptKind.TSX
    : /\.jsx$/i.test(filePath)
      ? ts.ScriptKind.JSX
      : /\.ts$/i.test(filePath)
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;

  const sf = ts.createSourceFile(filePath, sourceCode, ts.ScriptTarget.Latest, false, scriptKind);
  const runtimeSymbols = new Set<string>();
  let sawLucideDecl = false;

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      if (!ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== "lucide-react") {
        continue;
      }
      const clause = stmt.importClause;
      if (!clause || clause.isTypeOnly) continue;
      if (clause.name) return null; // default import -> fall back
      const bindings = clause.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) return null; // namespace `* as` -> fall back

      sawLucideDecl = true;
      for (const el of bindings.elements) {
        if (el.isTypeOnly) continue;
        const exportedName = (el.propertyName ?? el.name).text;
        if (KNOWN_LUCIDE_TYPES.has(exportedName)) continue;
        if (index.symbolToSlug.has(exportedName) || SPECIAL_RUNTIME_EXPORTS.has(exportedName)) {
          runtimeSymbols.add(exportedName);
        } else {
          return null;
        }
      }
    } else if (ts.isExportDeclaration(stmt)) {
      if (
        !stmt.moduleSpecifier ||
        !ts.isStringLiteral(stmt.moduleSpecifier) ||
        stmt.moduleSpecifier.text !== "lucide-react"
      ) {
        continue;
      }
      if (stmt.isTypeOnly) continue;
      if (!stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) return null; // `export *` -> fall back

      sawLucideDecl = true;
      for (const el of stmt.exportClause.elements) {
        if (el.isTypeOnly) continue;
        const exportedName = (el.propertyName ?? el.name).text;
        if (KNOWN_LUCIDE_TYPES.has(exportedName)) continue;
        if (index.symbolToSlug.has(exportedName) || SPECIAL_RUNTIME_EXPORTS.has(exportedName)) {
          runtimeSymbols.add(exportedName);
        } else {
          return null;
        }
      }
    }
  }

  if (!sawLucideDecl || runtimeSymbols.size === 0) return null;
  return [...runtimeSymbols].sort();
}

/**
 * Minimal shared Lucide icon runtime (matches `lucide-react@0.511.0` verbatim) emitted
 * at most once per compiled preview bundle. Imports only `react` (singleton via importmap).
 */
export const LUCIDE_SHAKEN_RUNTIME_SOURCE = `
import { forwardRef, createElement } from "react";

const defaultAttributes = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

const toKebabCase = (str) => str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const toCamelCase = (str) => str.replace(/^([A-Z])|[\\s-_]+(\\w)/g, (_m, p1, p2) => (p2 ? p2.toUpperCase() : p1.toLowerCase()));
const toPascalCase = (str) => {
  const c = toCamelCase(str);
  return c.charAt(0).toUpperCase() + c.slice(1);
};
const mergeClasses = (...classes) =>
  classes.filter((c, i, arr) => Boolean(c) && c.trim() !== "" && arr.indexOf(c) === i).join(" ").trim();
const hasA11yProp = (props) => {
  for (const prop in props) {
    if (prop.startsWith("aria-") || prop === "role" || prop === "title") return true;
  }
  return false;
};

export const Icon = forwardRef(function LucideIconBase(
  {
    color = "currentColor",
    size = 24,
    strokeWidth = 2,
    absoluteStrokeWidth,
    className = "",
    children,
    iconNode,
    ...rest
  },
  ref,
) {
  return createElement(
    "svg",
    {
      ref,
      ...defaultAttributes,
      width: size,
      height: size,
      stroke: color,
      strokeWidth: absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth,
      className: mergeClasses("lucide", className),
      ...(!children && !hasA11yProp(rest) ? { "aria-hidden": "true" } : null),
      ...rest,
    },
    [
      ...(Array.isArray(iconNode) ? iconNode.map(([tag, attrs]) => createElement(tag, attrs)) : []),
      ...(Array.isArray(children) ? children : children !== undefined ? [children] : []),
    ],
  );
});

export function createLucideIcon(iconName, iconNode) {
  const Component = forwardRef(function LucideIconItem({ className, ...props }, ref) {
    return createElement(Icon, {
      ref,
      iconNode,
      className: mergeClasses("lucide-" + toKebabCase(toPascalCase(iconName)), "lucide-" + iconName, className),
      ...props,
    });
  });
  Component.displayName = toPascalCase(iconName);
  return Component;
}
`;

export function buildShakenLucideModule(symbols: readonly string[]): string | null {
  const index = getLucideIndex();
  if (!index || symbols.length === 0) return null;

  const lines: string[] = [
    `import { createLucideIcon, Icon } from "studio-lucide-runtime";`,
  ];

  for (const sym of symbols) {
    if (sym === "createLucideIcon") {
      lines.push(`export { createLucideIcon };`);
      continue;
    }
    if (sym === "Icon") {
      lines.push(`export { Icon };`);
      continue;
    }
    const slug = index.symbolToSlug.get(sym);
    if (!slug) return null;
    const nodeJson = loadIconNodeJson(index, slug);
    if (!nodeJson) return null;
    lines.push(`export const ${sym} = createLucideIcon(${JSON.stringify(slug)}, ${nodeJson});`);
  }

  return lines.join("\n");
}
