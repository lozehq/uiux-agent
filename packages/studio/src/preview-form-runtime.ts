import ts from "typescript";
import { getLocalPreviewVendorEntry } from "./preview-vendor-entries.js";

export function isFormischGraphImport(specifier: string): boolean {
  return /^(?:@formisch\/react|valibot)(?:@|\/|$)/.test(specifier);
}

export function isEmblaGraphImport(specifier: string): boolean {
  return /^embla-carousel(?:-(?:react|autoplay))?(?:@|\/|$)/.test(specifier);
}

export function isZustandImport(specifier: string): boolean {
  return /^zustand(?:@|\/|$)/.test(specifier);
}

export function isJotaiImport(specifier: string): boolean {
  return /^jotai(?:@|\/|$)/.test(specifier);
}

export function isStatelyGraphImport(specifier: string): boolean {
  return /^(?:react-stately|@react-stately\/data)(?:@|\/|$)/.test(specifier);
}

export function isLenisImport(specifier: string): boolean {
  return !specifier.endsWith(".css") && /^lenis(?:@|\/|$)/.test(specifier);
}

export function isTsParticlesImport(specifier: string): boolean {
  return /^@tsparticles\/(?:react|slim)(?:@|\/|$)/.test(specifier);
}

function scriptKindForPath(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) return ts.ScriptKind.TS;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TSX;
}

function resolveStaticString(expr: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(expr)) return expr.text;
  if (ts.isNumericLiteral(expr)) return expr.text;
  if (ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr)) {
    return resolveStaticString(expr.expression);
  }
  if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isTypeAssertionExpression(expr)) {
    return resolveStaticString(expr.expression);
  }
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = resolveStaticString(expr.left);
    const right = resolveStaticString(expr.right);
    if (left !== undefined && right !== undefined) return left + right;
  }
  return undefined;
}

function isAmbientDeclaration(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return Boolean(ts.getModifiers(node)?.some((mod) => mod.kind === ts.SyntaxKind.DeclareKeyword));
}

function isCompatibleEmbla(spec: string, pin?: string): boolean {
  if (/^embla-carousel(?:@|$)/.test(spec)) {
    const version = (pin ?? spec).slice("embla-carousel".length);
    return version === "" || version === "@8.6.0" || version === "@^8.6.0" || version === "@~8.6.0";
  }
  return Boolean(getLocalPreviewVendorEntry(spec, pin ? [pin] : undefined));
}

function isCompatibleStately(spec: string, pin?: string): boolean {
  if (pin && /^react-stately(?:@|$)/.test(spec)) {
    return Boolean(getLocalPreviewVendorEntry("react-stately/useListData", [pin]));
  }
  return Boolean(getLocalPreviewVendorEntry(spec, pin ? [pin] : undefined));
}

function hasCoupledPackageConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
  isTargetImport: (specifier: string) => boolean,
  pinPattern: RegExp,
  keywords: readonly string[],
  isCompatible: (spec: string, pin?: string) => boolean = (spec, pin) =>
    Boolean(getLocalPreviewVendorEntry(spec, pin ? [pin] : undefined)),
): boolean {
  for (const [filePath, file] of files) {
    for (const pin of file.dependencies ?? []) {
      const packageName = pinPattern.exec(pin)?.[1];
      if (packageName && !isCompatible(packageName, pin)) return true;
    }
    if (
      !keywords.some((kw) => file.content.includes(kw)) &&
      !file.content.includes("\\u") &&
      !file.content.includes("\\x") &&
      !/\bimport\s*\(/.test(file.content)
    ) {
      continue;
    }
    const source = ts.createSourceFile(
      filePath,
      file.content,
      ts.ScriptTarget.Latest,
      false,
      scriptKindForPath(filePath),
    );
    let conflict = false;

    const check = (spec: string) => {
      if (isTargetImport(spec) && !isCompatible(spec)) conflict = true;
    };

    const visit = (node: ts.Node): void => {
      if (conflict || isAmbientDeclaration(node)) return;
      if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const erased =
          clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
          (!clause?.name &&
            bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length > 0 &&
            bindings.elements.every((el) => el.isTypeOnly));
        if (!erased) check(node.moduleSpecifier.text);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.exportClause;
        const erased =
          node.isTypeOnly ||
          (clause &&
            ts.isNamedExports(clause) &&
            clause.elements.length > 0 &&
            clause.elements.every((el) => el.isTypeOnly));
        if (!erased) check(node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        const spec = arg ? resolveStaticString(arg) : undefined;
        if (spec) check(spec);
      }
      ts.forEachChild(node, visit);
    };

    visit(source);
    if (conflict) return true;
  }
  return false;
}

/** Keep coupled @formisch/react + valibot imports on one consistent version graph. */
export function hasFormischGraphConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    isFormischGraphImport,
    /^(@formisch\/react|valibot)(?:@|$)/,
    ["formisch", "valibot"],
  );
}

/** Keep coupled embla-carousel / react / autoplay imports on one consistent version graph. */
export function hasEmblaGraphConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    isEmblaGraphImport,
    /^(embla-carousel(?:-(?:react|autoplay))?)(?:@|$)/,
    ["embla-carousel"],
    isCompatibleEmbla,
  );
}

/** Detect when edited source requests a non-local @plop-ui/react version so the local PlopProvider fixture steps aside. */
export function hasPlopUiConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    (spec) => /^@plop-ui\/react(?:@|\/|$)/.test(spec),
    /^(@plop-ui\/react)(?:@|$)/,
    ["@plop-ui/react"],
  );
}

/** Keep zustand root and subpath imports (e.g. zustand/react/shallow) on one consistent version graph. */
export function hasZustandConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(files, isZustandImport, /^(zustand)(?:@|$)/, ["zustand"]);
}

/** Keep jotai root and subpath imports (e.g. jotai/utils) on one consistent version graph. */
export function hasJotaiConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(files, isJotaiImport, /^(jotai)(?:@|$)/, ["jotai"]);
}

/** Keep react-stately subpaths and @react-stately/data on one consistent version graph. */
export function hasStatelyGraphConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    isStatelyGraphImport,
    /^(react-stately|@react-stately\/data)(?:@|$)/,
    ["react-stately"],
    isCompatibleStately,
  );
}

/** Keep lenis root and lenis/react on one consistent version graph. */
export function hasLenisConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(files, isLenisImport, /^(lenis)(?:@|$)/, ["lenis"]);
}

/** Keep @tsparticles/react and @tsparticles/slim on one consistent engine version graph. */
export function hasTsParticlesConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    isTsParticlesImport,
    /^(@tsparticles\/(?:react|slim))(?:@|$)/,
    ["@tsparticles/"],
  );
}

/** Detect when edited source requests a non-local @xyflow/react version so local ReactFlow fixtures step aside. */
export function hasXyflowConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  return hasCoupledPackageConflict(
    files,
    (spec) => !spec.endsWith(".css") && /^@xyflow\/react(?:@|\/|$)/.test(spec),
    /^(@xyflow\/react)(?:@|$)/,
    ["@xyflow/react"],
  );
}
