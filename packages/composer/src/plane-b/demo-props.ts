import ts from "typescript";
import { findVaultMarkers } from "./leak-gate.js";

/**
 * Plane B only: literal prop values from a mother component's own demo
 * examples (vault `examples[].code`). The demo is the author's picture of how
 * the component should look, so its copy beats anything synthesized.
 *
 * Only JSON-safe literals are taken (strings, numbers, booleans, null, and
 * arrays/objects of those, also through `const` bindings), and only for props
 * the component's own type declares. Callbacks, styling hooks, asset URLs,
 * paths and anything carrying a vault marker are dropped. The result is plain
 * JSON values, never source text.
 */
export type DemoValue = string | number | boolean | null | DemoValue[] | { [key: string]: DemoValue };

export interface DemoPropsOptions {
  componentName: string;
  /** Prop names the component's type declares. */
  allowed: Iterable<string>;
  /** Props the server owns (callbacks, controlled state). */
  exclude?: Iterable<string>;
  /** Private file paths that must not appear in a value. */
  privatePaths?: string[];
}

export interface DemoPropsResult {
  props: Record<string, DemoValue>;
  /** Title of the example the values came from. */
  example?: string;
}

const MAX_DEPTH = 6;
const MAX_STRING = 240;
const MAX_ITEMS = 12;
const SKIP_KEY = /^(on[A-Z]|class(Name)?$|style$|children$|key$|ref$|as$)/;
const ASSET_KEY = /url|href|src|image|img|icon|avatar|logo|photo|video|poster/i;
const PATH_LIKE = /^(\.{0,2}\/|~\/|[A-Za-z]:[\\/])|\\|<\/?script/i;

type Consts = Map<string, ts.Expression>;

class Unsafe extends Error {}

function safeString(text: string, privatePaths: string[]): string {
  if (text.length > MAX_STRING || PATH_LIKE.test(text.trim())) throw new Unsafe();
  if (findVaultMarkers(text).length > 0) throw new Unsafe();
  if (privatePaths.some((path) => path && text.includes(path))) throw new Unsafe();
  return text;
}

function keyOf(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

function jsonOf(expr: ts.Expression, consts: Consts, paths: string[], depth: number, seen: Set<string>): DemoValue {
  if (depth > MAX_DEPTH) throw new Unsafe();
  if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isTypeAssertionExpression(expr)) {
    return jsonOf(expr.expression, consts, paths, depth, seen);
  }
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return safeString(expr.text, paths);
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(expr.operand)) {
    return -Number(expr.operand.text);
  }
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (expr.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isIdentifier(expr)) {
    const bound = consts.get(expr.text);
    if (!bound || seen.has(expr.text)) throw new Unsafe();
    return jsonOf(bound, consts, paths, depth + 1, new Set([...seen, expr.text]));
  }
  if (ts.isArrayLiteralExpression(expr)) {
    if (expr.elements.length > MAX_ITEMS) throw new Unsafe();
    return expr.elements.map((element) => {
      if (ts.isSpreadElement(element) || ts.isOmittedExpression(element)) throw new Unsafe();
      return jsonOf(element, consts, paths, depth + 1, seen);
    });
  }
  if (ts.isObjectLiteralExpression(expr)) {
    const out: Record<string, DemoValue> = {};
    for (const property of expr.properties) {
      let key: string | undefined;
      let value: ts.Expression | undefined;
      if (ts.isPropertyAssignment(property)) {
        key = keyOf(property.name);
        value = property.initializer;
      } else if (ts.isShorthandPropertyAssignment(property)) {
        key = property.name.text;
        value = property.name;
      } else {
        throw new Unsafe();
      }
      if (!key) throw new Unsafe();
      // A nested asset (image, icon) would point at a file the package does not ship.
      if (ASSET_KEY.test(key)) continue;
      try {
        out[key] = jsonOf(value, consts, paths, depth + 1, seen);
      } catch (error) {
        // Functions and JSX inside an item (an icon, a click handler) are left to the component.
        if (error instanceof Unsafe && !isLiteralLike(value)) continue;
        throw error;
      }
    }
    return out;
  }
  throw new Unsafe();
}

/** A value that should have been a plain literal; an unsafe one taints the whole object. */
function isLiteralLike(expr: ts.Expression): boolean {
  return ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr);
}

function collectConsts(source: ts.SourceFile): Consts {
  const consts: Consts = new Map();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && !consts.has(node.name.text)) {
      const list = node.parent;
      if (ts.isVariableDeclarationList(list) && list.flags & ts.NodeFlags.Const) consts.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return consts;
}

function tagName(node: ts.JsxTagNameExpression): string {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return "";
}

function reactAttributes(code: string, componentName: string, paths: string[]): Map<string, DemoValue> | undefined {
  const source = ts.createSourceFile("demo.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = collectConsts(source);
  let element: ts.JsxAttributes | undefined;
  const visit = (node: ts.Node): void => {
    if (element) return;
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && tagName(node.tagName) === componentName) {
      element = node.attributes;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!element) return undefined;
  const values = new Map<string, DemoValue>();
  for (const attribute of element.properties) {
    try {
      if (ts.isJsxSpreadAttribute(attribute)) {
        const spread = jsonOf(attribute.expression, consts, paths, 0, new Set());
        if (spread && typeof spread === "object" && !Array.isArray(spread)) {
          for (const [key, value] of Object.entries(spread)) values.set(key, value);
        }
        continue;
      }
      const name = ts.isIdentifier(attribute.name) ? attribute.name.text : undefined;
      if (!name) continue;
      const init = attribute.initializer;
      if (!init) values.set(name, true);
      else if (ts.isStringLiteral(init)) values.set(name, safeString(init.text, paths));
      else if (ts.isJsxExpression(init) && init.expression) values.set(name, jsonOf(init.expression, consts, paths, 0, new Set()));
    } catch {
      // Not a literal (a handler, JSX, a computed value): the component keeps its own default.
    }
  }
  return values;
}

function kebab(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function camel(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function vueAttributes(code: string, componentName: string, paths: string[]): Map<string, DemoValue> | undefined {
  const tag = new RegExp(`<(?:${componentName}|${kebab(componentName)})(?=[\\s/>])([^>]*?)/?>`);
  const match = tag.exec(code);
  if (!match) return undefined;
  const scripts = [...code.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((block) => block[1] ?? "");
  const scriptText = scripts.length > 0 ? scripts.join("\n") : code.slice(0, match.index);
  const consts = collectConsts(ts.createSourceFile("demo.ts", scriptText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
  const values = new Map<string, DemoValue>();
  for (const attr of (match[1] ?? "").matchAll(/([:@#]?[\w.-]+)(?:\s*=\s*"([^"]*)")?/g)) {
    const raw = attr[1]!;
    if (raw.startsWith("@") || raw.startsWith("#") || raw.startsWith("v-")) continue;
    try {
      if (raw.startsWith(":")) {
        const expression = ts.createSourceFile("attr.ts", `(${attr[2] ?? ""})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        const statement = expression.statements[0];
        if (!statement || !ts.isExpressionStatement(statement)) continue;
        values.set(camel(raw.slice(1)), jsonOf(statement.expression, consts, paths, 0, new Set()));
      } else {
        values.set(camel(raw), attr[2] === undefined ? true : safeString(attr[2], paths));
      }
    } catch {
      // Not a literal: the component keeps its own default.
    }
  }
  return values;
}

/**
 * Props from the first example that renders the component. Values the
 * component's type does not declare, or the server owns, are left out.
 */
export function extractDemoProps(
  examples: Array<{ title: string; code: string }>,
  kind: "react" | "vue",
  options: DemoPropsOptions,
): DemoPropsResult {
  const allowed = new Set(options.allowed);
  const exclude = new Set(options.exclude ?? []);
  const paths = options.privatePaths ?? [];
  for (const example of examples) {
    let values: Map<string, DemoValue> | undefined;
    try {
      values = kind === "react"
        ? reactAttributes(example.code, options.componentName, paths)
        : vueAttributes(example.code, options.componentName, paths);
    } catch {
      values = undefined;
    }
    if (!values) continue;
    const props: Record<string, DemoValue> = {};
    for (const [key, value] of values) {
      if (!allowed.has(key) || exclude.has(key) || SKIP_KEY.test(key) || ASSET_KEY.test(key)) continue;
      props[key] = value;
    }
    if (Object.keys(props).length > 0) return { props, example: example.title };
  }
  return { props: {} };
}
