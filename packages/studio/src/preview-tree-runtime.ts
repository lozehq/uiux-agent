import ts from "typescript";
import { getLocalPreviewVendorEntry } from "./preview-vendor-entries.js";

export function isHeadlessTreeImport(specifier: string): boolean {
  return /^@headless-tree\/(?:core|react)(?:@|\/|$)/.test(specifier);
}

/** Keep explicit incompatible core/hooks on the external path as one graph. */
export function hasHeadlessTreeConflict(files: Iterable<{ content: string; dependencies?: readonly string[] }>): boolean {
  for (const file of files) {
    for (const pin of file.dependencies ?? []) {
      const packageName = /^(@headless-tree\/(?:core|react))(?:@|$)/.exec(pin)?.[1];
      if (packageName && !getLocalPreviewVendorEntry(packageName, [pin])) return true;
    }
    if (!file.content.includes("@headless-tree/")) continue;
    const source = ts.createSourceFile("preview.tsx", file.content, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    let conflict = false;
    const check = (specifier: string) => {
      if (isHeadlessTreeImport(specifier) && !getLocalPreviewVendorEntry(specifier)) conflict = true;
    };
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const erased = clause?.isTypeOnly || (!clause?.name && bindings && ts.isNamedImports(bindings) &&
          bindings.elements.length > 0 && bindings.elements.every(element => element.isTypeOnly));
        if (!erased) check(node.moduleSpecifier.text);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.exportClause;
        const erased = node.isTypeOnly || (clause && ts.isNamedExports(clause) &&
          clause.elements.length > 0 && clause.elements.every(element => element.isTypeOnly));
        if (!erased) check(node.moduleSpecifier.text);
      }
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
