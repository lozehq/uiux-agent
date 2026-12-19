import ts from "typescript";
import { getLocalPreviewVendorEntry } from "./preview-vendor-entries.js";

export function isGsapImport(specifier: string): boolean {
  return /^(?:gsap|@gsap\/react)(?:@|\/|$)/.test(specifier);
}

/** Select the local GSAP graph only when all authored imports and peer pins fit it. */
export function hasGsapRuntimeConflict(
  files: Iterable<{ content: string; dependencies?: readonly string[] }>,
): boolean {
  for (const file of files) {
    for (const pin of file.dependencies ?? []) {
      const packageName = /^(gsap|@gsap\/react)(?:@|$)/.exec(pin)?.[1];
      if (packageName && !getLocalPreviewVendorEntry(packageName, [pin])) return true;
    }
    if (!file.content.includes("gsap")) continue;
    const source = ts.createSourceFile("preview.tsx", file.content, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    let conflict = false;
    const check = (specifier: string) => {
      if (isGsapImport(specifier) && !getLocalPreviewVendorEntry(specifier)) conflict = true;
    };
    const visit = (node: ts.Node): void => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier)) check(node.moduleSpecifier.text);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteralLike(argument)) check(argument.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (conflict) return true;
  }
  return false;
}
