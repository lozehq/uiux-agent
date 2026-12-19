import ts from "typescript";
import { HOST_RUNTIME_MODULE } from "../host-bundle.js";
import { exportCompileError } from "./export-types.js";

/**
 * Moves the preview's page behavior code into the export. In the preview,
 * `mountApp(root)` sets the page markup with innerHTML and calls the mount
 * runtime; in the export the host framework renders the markup and mounts the
 * components, so those two statements go and the rest becomes `wirePage(root)`.
 * A `data-uiux-wired` guard keeps a second call (React strict mode) from
 * binding the listeners twice.
 */
const MOUNT_FUNCTION = "mountHostNodes";

function isInnerHtmlAssignment(statement: ts.Statement): boolean {
  if (!ts.isExpressionStatement(statement)) return false;
  const expression = statement.expression;
  return ts.isBinaryExpression(expression)
    && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isPropertyAccessExpression(expression.left)
    && expression.left.name.text === "innerHTML";
}

function isMountCall(statement: ts.Statement): boolean {
  return ts.isExpressionStatement(statement)
    && ts.isCallExpression(statement.expression)
    && ts.isIdentifier(statement.expression.expression)
    && statement.expression.expression.text === MOUNT_FUNCTION;
}

function isRuntimeImport(statement: ts.Statement): boolean {
  return ts.isImportDeclaration(statement)
    && ts.isStringLiteral(statement.moduleSpecifier)
    && statement.moduleSpecifier.text === HOST_RUNTIME_MODULE;
}

function declaredNames(statement: ts.VariableStatement): string[] {
  return statement.declarationList.declarations.flatMap((declaration) => (ts.isIdentifier(declaration.name) ? [declaration.name.text] : []));
}

function mentions(text: string, name: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/\$/g, "\\$")}([^A-Za-z0-9_$]|$)`).test(text);
}

/** TypeScript source of `export function wirePage(root: HTMLElement): void`. */
export function extractPageBehaviors(appModuleTs: string): string {
  const source = ts.createSourceFile("app-module.ts", appModuleTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const mountApp = source.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "mountApp" && Boolean(statement.body));
  if (!mountApp?.body) throw exportCompileError("The page has no mountApp function to take its behavior code from.");
  const param = mountApp.parameters[0];
  const rootName = param && ts.isIdentifier(param.name) ? param.name.text : "root";

  const kept = mountApp.body.statements.filter((statement) => !isInnerHtmlAssignment(statement) && !isMountCall(statement));
  const body = kept.map((statement) => appModuleTs.slice(statement.getStart(source), statement.end)).join("\n  ");
  const others = source.statements.filter((statement) => statement !== mountApp && !isRuntimeImport(statement));
  if (others.some((statement) => ts.isImportDeclaration(statement) || (ts.isExportDeclaration(statement) && statement.moduleSpecifier))) {
    throw exportCompileError("The page imports a module other than the mount runtime.");
  }
  // Top-level constants used only by the removed statements (the markup string) are dropped.
  const usedText = [body, ...others.map((statement) => appModuleTs.slice(statement.getStart(source), statement.end))].join("\n");
  const topLevel = others.filter((statement) => {
    if (!ts.isVariableStatement(statement)) return true;
    const names = declaredNames(statement);
    const ownText = appModuleTs.slice(statement.getStart(source), statement.end);
    const rest = usedText.replace(ownText, "");
    return names.length === 0 || names.some((name) => mentions(rest, name));
  }).map((statement) => appModuleTs.slice(statement.getStart(source), statement.end));

  const guard = `if (${rootName}.dataset.uiuxWired === "1") return;\n  ${rootName}.dataset.uiuxWired = "1";`;
  return [
    ...topLevel,
    `export function wirePage(${rootName}: HTMLElement): void {\n  ${guard}${body ? `\n  ${body}` : ""}\n}`,
  ].join("\n\n").concat("\n");
}

/** Plain JavaScript for HTML hosts. */
export function transpileBehaviors(behaviorsTs: string): string {
  const result = ts.transpileModule(behaviorsTs, {
    fileName: "page-behaviors.ts",
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: false },
  });
  if (result.diagnostics && result.diagnostics.length > 0) throw exportCompileError("The page behavior code could not be converted to JavaScript.");
  return result.outputText;
}
