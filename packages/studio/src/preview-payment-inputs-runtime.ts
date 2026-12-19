import ts from "typescript";
import { getLocalPreviewVendorEntry } from "./preview-vendor-entries.js";

export function isPaymentInputsImport(specifier: string): boolean {
  return /^react-payment-inputs(?:@|\/|$)/.test(specifier);
}

function isPaymentInputsRoot(specifier: string): boolean {
  return specifier === "react-payment-inputs" || specifier === "react-payment-inputs@1.2.0";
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
  if (ts.isParenthesizedExpression(expr)) return resolveStaticString(expr.expression);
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

/**
 * Keep react-payment-inputs and its /images subpath on one consistent graph,
 * and fall back to the external proxy whenever PaymentInputsWrapper (which
 * requires styled-components) or an incompatible version is requested.
 */
export function hasPaymentInputsConflict(
  files: Iterable<readonly [string, { content: string; dependencies?: readonly string[] }]>,
): boolean {
  for (const [filePath, file] of files) {
    for (const pin of file.dependencies ?? []) {
      if (/^react-payment-inputs(?:@|$)/.test(pin) && !getLocalPreviewVendorEntry("react-payment-inputs", [pin])) {
        return true;
      }
    }
    if (!file.content.includes("payment") && !file.content.includes("\\u") && !file.content.includes("\\x")) {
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

    const visit = (node: ts.Node): void => {
      if (conflict || isAmbientDeclaration(node)) return;
      if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        if (isPaymentInputsImport(spec)) {
          const clause = node.importClause;
          const bindings = clause?.namedBindings;
          const erased =
            clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
            (!clause?.name &&
              bindings &&
              ts.isNamedImports(bindings) &&
              bindings.elements.length > 0 &&
              bindings.elements.every((el) => el.isTypeOnly));
          if (!erased) {
            if (!getLocalPreviewVendorEntry(spec)) {
              conflict = true;
              return;
            }
            if (isPaymentInputsRoot(spec)) {
              if (bindings && ts.isNamespaceImport(bindings)) {
                conflict = true;
                return;
              }
              if (
                bindings &&
                ts.isNamedImports(bindings) &&
                bindings.elements.some((el) => !el.isTypeOnly && (el.propertyName?.text ?? el.name.text) === "PaymentInputsWrapper")
              ) {
                conflict = true;
                return;
              }
            }
          }
        }
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        if (isPaymentInputsImport(spec)) {
          const clause = node.exportClause;
          const erased =
            node.isTypeOnly ||
            (clause &&
              ts.isNamedExports(clause) &&
              clause.elements.length > 0 &&
              clause.elements.every((el) => el.isTypeOnly));
          if (!erased) {
            if (!getLocalPreviewVendorEntry(spec)) {
              conflict = true;
              return;
            }
            if (isPaymentInputsRoot(spec)) {
              if (!clause || ts.isNamespaceExport(clause)) {
                conflict = true;
                return;
              }
              if (
                ts.isNamedExports(clause) &&
                clause.elements.some((el) => !el.isTypeOnly && (el.propertyName?.text ?? el.name.text) === "PaymentInputsWrapper")
              ) {
                conflict = true;
                return;
              }
            }
          }
        }
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        const spec = arg ? resolveStaticString(arg) : undefined;
        if (spec && isPaymentInputsImport(spec)) {
          if (!getLocalPreviewVendorEntry(spec) || isPaymentInputsRoot(spec)) {
            conflict = true;
            return;
          }
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(source);
    if (conflict) return true;
  }
  return false;
}
