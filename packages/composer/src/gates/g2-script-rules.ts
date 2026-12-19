import ts from "typescript";
import { findVaultMarkers } from "../plane-b/leak-gate.js";

/**
 * GATE G2: static security scan of the code we generate.
 *
 * Rules run on the TypeScript AST, so a word in a comment, in visible copy or
 * as an object key never counts; only real calls, constructions, global
 * references and member accesses do. Strings are checked for script-bearing
 * HTML (javascript: URLs, inline on* handlers, <script> tags).
 *
 * A finding carries only a rule id, the output field and a fixed explanation.
 * It never carries the matched source, path or vault text.
 */

export type G2Code = "ERR_GATE_G2_UNSAFE_SCRIPT" | "ERR_GATE_G2_VAULT_LEAK" | "ERR_GATE_G2_TOKEN_VIOLATION";

export interface GateIssue {
  gateId: "G1" | "G2";
  ruleId: string;
  /** Output field the rule fired in, e.g. "appModuleTs", "css" or "hostRuntime". */
  field: string;
  message: string;
  suggestion: string;
}

export interface G2Finding extends GateIssue {
  gateId: "G2";
  code: G2Code;
}

interface RuleText {
  code: G2Code;
  message: string;
  suggestion: string;
}

const NO_NETWORK = "Generated UI runs offline in a sandbox; remove the network call and render static or in-memory data instead.";
const NO_STORAGE = "Keep state in memory (variables or DOM attributes) instead of browser storage or cookies.";

export const G2_RULES: Record<string, RuleText> = {
  "unsafe-eval": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Calls eval.", suggestion: "Remove eval and write the logic as normal code." },
  "unsafe-function-constructor": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Builds code with the Function constructor.", suggestion: "Remove Function(...) and write the logic as normal code." },
  "string-timer": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Passes a string to setTimeout or setInterval.", suggestion: "Pass a function to the timer instead of a string." },
  "dynamic-import": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses a dynamic import().", suggestion: "Remove dynamic imports; the module must be self-contained." },
  "document-write": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses document.write or document.writeln.", suggestion: "Render into the mount root with DOM APIs or innerHTML instead." },
  "script-element": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Creates a <script> element.", suggestion: "Do not inject scripts; put the logic directly in mountApp." },
  "inline-script-tag": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "An HTML string contains a <script> tag.", suggestion: "Remove the <script> tag and put the logic directly in mountApp." },
  "javascript-url": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "A string contains a javascript: URL.", suggestion: "Use a real link or a button with an event listener instead of a javascript: URL." },
  "inline-event-handler": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "An HTML string contains an inline on* event handler attribute.", suggestion: "Remove inline on*= attributes and attach listeners with addEventListener in mountApp." },
  "network-fetch": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses fetch.", suggestion: NO_NETWORK },
  "network-xhr": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses XMLHttpRequest.", suggestion: NO_NETWORK },
  "network-websocket": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Opens a WebSocket.", suggestion: NO_NETWORK },
  "network-eventsource": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Opens an EventSource.", suggestion: NO_NETWORK },
  "network-beacon": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses navigator.sendBeacon.", suggestion: NO_NETWORK },
  "network-worker": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Starts a Worker, SharedWorker or importScripts.", suggestion: "Run the logic on the main thread inside mountApp." },
  "storage-cookie": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Reads or writes document.cookie.", suggestion: NO_STORAGE },
  "storage-web": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Uses localStorage, sessionStorage or indexedDB.", suggestion: NO_STORAGE },
  "frame-escape": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "Reaches outside the preview frame (window.parent, window.top or window.opener).", suggestion: "Only touch the mount root and its own document." },
  "css-import": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "CSS uses @import.", suggestion: "Inline the styles instead of importing a stylesheet." },
  "css-dangerous-value": { code: "ERR_GATE_G2_UNSAFE_SCRIPT", message: "CSS contains a script-bearing value (javascript:, expression(), behavior or -moz-binding).", suggestion: "Remove the script-bearing CSS value." },
  "vault-marker": { code: "ERR_GATE_G2_VAULT_LEAK", message: "Contains a private vault marker.", suggestion: "Remove vault markers and internal notes; write the code in your own words." },
  "private-path": { code: "ERR_GATE_G2_VAULT_LEAK", message: "Names a private absolute or vault file path.", suggestion: "Remove file paths from code, strings and comments." },
  "undefined-token": { code: "ERR_GATE_G2_TOKEN_VIOLATION", message: "CSS uses var(--name) with no fallback for a custom property that is never defined.", suggestion: "Define the custom property (for example in :root), use a namespace design token, or give var() a fallback value." },
};

export function g2Finding(ruleId: keyof typeof G2_RULES & string, field: string): G2Finding {
  const rule = G2_RULES[ruleId]!;
  return { gateId: "G2", code: rule.code, ruleId, field, message: rule.message, suggestion: rule.suggestion };
}

const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self"]);

/** Global identifiers that are unsafe whenever they are referenced as a value. */
const GLOBAL_REFERENCE_RULES: Record<string, string> = {
  eval: "unsafe-eval",
  fetch: "network-fetch",
  XMLHttpRequest: "network-xhr",
  WebSocket: "network-websocket",
  EventSource: "network-eventsource",
  Worker: "network-worker",
  SharedWorker: "network-worker",
  importScripts: "network-worker",
  localStorage: "storage-web",
  sessionStorage: "storage-web",
  indexedDB: "storage-web",
};

/** Members of window / globalThis / self that are unsafe to touch. */
const GLOBAL_MEMBER_RULES: Record<string, string> = {
  ...GLOBAL_REFERENCE_RULES,
  Function: "unsafe-function-constructor",
  parent: "frame-escape",
  top: "frame-escape",
  opener: "frame-escape",
};

const JS_URL_ALONE = /^\s*javascript\s*:/i;
const JS_URL_IN_ATTRIBUTE = /=\s*["']?\s*javascript\s*:/i;
const INLINE_HANDLER = /<[a-z][^<>]*?\son[a-z]+\s*=/i;
const SCRIPT_TAG = /<script\b/i;

const WINDOWS_USER_PATH = /\b[a-z]:[\\/]+(?:users|documents and settings)[\\/]+[^\\/\s"'`<>]+/i;
const UNIX_PRIVATE_FILE = /(?:^|[^\w.-])\/(?:home|Users|root)\/[^/\s"'`<>]+\/[^\s"'`<>]*\.(?:[cm]?[jt]sx?|vue|svelte|css|scss|less|json|md|mdx|html?)\b/;

function scriptKind(field: string, kind: "ts" | "tsx" | "js"): ts.ScriptKind {
  if (kind === "tsx") return ts.ScriptKind.TSX;
  if (kind === "js") return ts.ScriptKind.JS;
  return field.endsWith("Tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

function propertyName(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

function accessTarget(node: ts.Expression): ts.Expression | undefined {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return node.expression;
  return undefined;
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current) || ts.isAsExpression(current)) {
    current = current.expression;
  }
  return current;
}

function isGlobalObject(node: ts.Expression | undefined): boolean {
  if (!node) return false;
  const inner = unwrap(node);
  return ts.isIdentifier(inner) && GLOBAL_OBJECTS.has(inner.text);
}

/** `document` or `window.document`. */
function isDocument(node: ts.Expression | undefined): boolean {
  if (!node) return false;
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner.text === "document";
  return propertyName(inner) === "document" && isGlobalObject(accessTarget(inner));
}

/** Identifier used as a value, not a property name, declaration name or type. */
function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isQualifiedName(parent)) return false;
  if (ts.isTypeReferenceNode(parent) || ts.isTypeQueryNode(parent) || ts.isExpressionWithTypeArguments(parent)) return false;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) return false;
  if (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent) ||
      ts.isExportSpecifier(parent) ||
      ts.isLabeledStatement(parent)) &&
    (parent as { name?: ts.Node }).name === node
  ) return false;
  if (ts.isBindingElement(parent) && (parent.name === node || parent.propertyName === node)) return false;
  if (ts.isJsxAttribute(parent)) return false;
  if ((ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) && parent.label === node) return false;
  return true;
}

function calleeName(expression: ts.Expression): { name: string; viaGlobal: boolean } | undefined {
  const inner = unwrap(expression);
  if (ts.isIdentifier(inner)) return { name: inner.text, viaGlobal: false };
  const name = propertyName(inner);
  if (name && isGlobalObject(accessTarget(inner))) return { name, viaGlobal: true };
  return undefined;
}

function isStringish(node: ts.Expression | undefined): boolean {
  if (!node) return false;
  const inner = unwrap(node);
  if (ts.isStringLiteralLike(inner) || ts.isTemplateExpression(inner)) return true;
  if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return isStringish(inner.left) || isStringish(inner.right);
  }
  return false;
}

function stringText(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => `x${span.literal.text}`).join("");
  }
  return undefined;
}

/**
 * A string used as JSX child content (`<h1>{"..."}</h1>`) renders as escaped
 * text, so markup or a javascript: prefix inside it cannot run. Attribute
 * values (`href="..."`, `href={"..."}`) are still checked.
 */
function isJsxTextContent(node: ts.Node): boolean {
  const parent = node.parent;
  return Boolean(parent && ts.isJsxExpression(parent) && parent.parent && !ts.isJsxAttribute(parent.parent));
}

function scanStringRules(text: string, add: (ruleId: string) => void): void {
  if (JS_URL_ALONE.test(text) || JS_URL_IN_ATTRIBUTE.test(text)) add("javascript-url");
  if (INLINE_HANDLER.test(text)) add("inline-event-handler");
  if (SCRIPT_TAG.test(text)) add("inline-script-tag");
}

export interface ScanScriptOptions {
  /** Exact private paths (vault relative paths) to look for; skipped for the host runtime. */
  privatePaths?: string[];
}

/** Text-level leak rules that also cover comments: vault markers and private paths. */
export function scanLeakText(field: string, text: string, privatePaths: string[] = []): G2Finding[] {
  const findings: G2Finding[] = [];
  if (findVaultMarkers(text).length > 0) findings.push(g2Finding("vault-marker", field));
  if (
    WINDOWS_USER_PATH.test(text) ||
    UNIX_PRIVATE_FILE.test(text) ||
    privatePaths.some((privatePath) => text.includes(privatePath))
  ) {
    findings.push(g2Finding("private-path", field));
  }
  return findings;
}

/** Scan one generated script (TS, TSX or JS). One finding per rule per field. */
export function scanGeneratedScript(
  field: string,
  source: string,
  kind: "ts" | "tsx" | "js" = "ts",
  options: ScanScriptOptions = {},
): G2Finding[] {
  const ruleIds = new Set<string>();
  const add = (ruleId: string) => ruleIds.add(ruleId);
  const file = ts.createSourceFile(`${field}.${kind}`, source, ts.ScriptTarget.Latest, true, scriptKind(field, kind));

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add("dynamic-import");
      const callee = calleeName(node.expression);
      if (callee) {
        if (callee.name === "Function") add("unsafe-function-constructor");
        if ((callee.name === "setTimeout" || callee.name === "setInterval") && isStringish(node.arguments?.[0])) add("string-timer");
      }
      const member = propertyName(unwrap(node.expression));
      if (member === "createElement" || member === "createElementNS") {
        const tag = node.arguments?.[node.arguments.length > 1 && member === "createElementNS" ? 1 : 0];
        if (tag && ts.isStringLiteralLike(unwrap(tag)) && /^\s*script\s*$/i.test((unwrap(tag) as ts.StringLiteralLike).text)) add("script-element");
      }
    }

    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const name = propertyName(node);
      const target = accessTarget(node);
      if (name) {
        if ((name === "write" || name === "writeln") && isDocument(target)) add("document-write");
        if (name === "cookie" && isDocument(target)) add("storage-cookie");
        if (name === "sendBeacon") add("network-beacon");
        if (isGlobalObject(target) && GLOBAL_MEMBER_RULES[name]) add(GLOBAL_MEMBER_RULES[name]!);
      }
    }

    if (ts.isIdentifier(node) && GLOBAL_REFERENCE_RULES[node.text] && isValueReference(node)) {
      add(GLOBAL_REFERENCE_RULES[node.text]!);
    }

    const text = stringText(node);
    if (text !== undefined) {
      if (!isJsxTextContent(node)) scanStringRules(text, add);
      if (ts.isTemplateExpression(node)) {
        // Spans hold their own expressions; literal parts were scanned above.
        node.templateSpans.forEach((span) => visit(span.expression));
        return;
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(file);

  const findings = [...ruleIds].map((ruleId) => g2Finding(ruleId, field));
  findings.push(...scanLeakText(field, source, options.privatePaths));
  return findings;
}
