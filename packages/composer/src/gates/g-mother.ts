import ts from "typescript";
import { ComposerError } from "../errors.js";
import { parseHtmlFragment, type PageElement, type PageNode } from "../export/page-tree.js";
import { extractRenderedHtml } from "../plane-b/static-markup.js";
import { isPageScroll } from "./page-layout.js";

/**
 * Gate G-MOTHER (spec 16, spec 17): mother components may be reused and
 * extended, never changed. Page CSS and markup may place a mounted component
 * and lay out what is around it, but must not restyle anything inside it, must
 * not style the mount element itself, and may only give its wrappers layout
 * (position, size, spacing). Only the page root may carry base text styles, and
 * only as design-token values.
 *
 * Spec 17 adds the rules that the selector rewrite (`page-css-scope.ts`) cannot
 * enforce, because they travel down by inheritance or bypass the CSS field:
 * wrapper declarations, custom properties, `!important`, `<style>` in markup,
 * utility classes in markup, unsupported at-rules and script that styles.
 *
 * `source: "server"` checks CSS the server wrote itself (the deterministic
 * page shell); it keeps the spec 16 rules only, since the stricter spec 17
 * rules are about what the model may write.
 */

export type MotherRule =
  | "reaches-inside-mount"
  | "untargeted-selector"
  | "inherited-text-on-wrapper"
  | "inline-text-on-wrapper"
  | "styles-mount-root"
  | "wrapper-non-layout"
  | "redefines-token"
  | "important"
  | "unsupported-at-rule"
  | "style-element"
  | "utility-class"
  | "script-style-injection"
  | "script-query"
  | "script-restyle";

export interface MotherIssue {
  ruleId: MotherRule;
  selector?: string;
  property?: string;
  /** Class name, at-rule or script API the issue is about, when it is not a selector or property. */
  detail?: string;
  message: string;
}

export interface MotherCheckOptions {
  /** Who wrote the CSS and markup. Defaults to "model". */
  source?: "model" | "server";
}

const MESSAGES: Record<MotherRule, string> = {
  "reaches-inside-mount": "This selector reaches inside a mounted mother component. Never style the component's own elements; style only your own wrappers and page shell.",
  "untargeted-selector": "This selector's target is not one of your own page elements (a bare element, attribute, universal or unknown class selector, globally, under html/body or under a wrapper that holds a mounted component), so it would restyle the mother component. Target a class or id that your own markup uses.",
  "inherited-text-on-wrapper": "This rule sets an inherited style (color, font, line-height, letter-spacing, text-*, cursor, visibility, fill and the like) on an element that wraps a mounted mother component, which changes the component. Move it to your own text elements; only the page root may set base text styles, and only as var(--token) values.",
  "inline-text-on-wrapper": "An inline style sets an inherited style on an element that wraps a mounted mother component. Remove it; only the page root may set base text styles, and only as var(--token) values.",
  "styles-mount-root": "This selector can land on the mount element itself (the component's root). Never style the mount element; put position and size on your own wrapper around the placeholder instead.",
  "wrapper-non-layout": "This rule sets a non-layout property on an element that wraps a mounted mother component. Wrappers may set layout: display, position, inset, z-index, order, grid-*, flex-*, gap, align/justify/place-*, margin, padding, width/height and their min/max, box-sizing, container-*, isolation, scroll-margin/padding/snap. Proven page-owned containers may use explicit overflow:auto/scroll or overflow-x/overflow-y:auto/scroll, never clipping or unproven values. Background and border are allowed only on the page root or a container that does not directly hold a placeholder. Use display state classes, not transform, to open and close panels containing mounts.",
  "redefines-token": "This defines a custom property the mother components could read (design tokens, theme or component variables). Define only your own variables, named --pg-*, and use the namespace tokens as they are.",
  "important": "!important is not allowed in page CSS. Raise specificity with your own classes instead.",
  "unsupported-at-rule": "This at-rule is not allowed in page CSS. Use only @media, @supports, @container, @layer, @keyframes, @font-face and @property.",
  "style-element": "The markup or script adds a <style> or <link> element. Put all page styles in the css field only.",
  "utility-class": "This class looks like a utility class (Tailwind and the like) and is not defined in your CSS. The page's own classes are only hooks for your CSS: define the class in the css field, or rename it; utility variants such as [&_p]: or *: are never allowed.",
  "script-style-injection": "The module creates or edits a stylesheet from script (style or link elements, CSSStyleSheet, adoptedStyleSheets, insertRule, styleSheets, cssText). Put all page styles in the css field.",
  "script-query": "The module queries elements in a way that can reach inside a mounted component: from document instead of the mount root, by tag or a non-literal selector, or with a selector whose last part has none of your own classes or ids. Query only your own elements by their class or id, starting from root.",
  "script-restyle": "The module writes style, className, the class or style attribute, or a utility class on an element it did not create. Toggle your own state classes with classList and style them in the css field; set only --pg-* variables with style.setProperty.",
};

/** Inherited properties: they pass from a wrapper into the mounted component. */
const INHERITED = /^(color|font|font-[a-z-]+|line-height|letter-spacing|word-spacing|word-break|overflow-wrap|word-wrap|hyphens|hyphenate-[a-z-]+|text-align|text-align-last|text-transform|text-indent|text-shadow|text-rendering|text-wrap|text-wrap-[a-z-]+|text-decoration|text-decoration-[a-z-]+|text-underline-[a-z-]+|text-emphasis|text-emphasis-[a-z-]+|text-justify|text-size-adjust|white-space|white-space-[a-z-]+|direction|unicode-bidi|writing-mode|text-orientation|list-style|list-style-[a-z-]+|quotes|tab-size|fill|fill-[a-z-]+|stroke|stroke-[a-z-]+|paint-order|visibility|cursor|caret-color|accent-color|color-scheme|pointer-events|image-rendering|-webkit-text-[a-z-]+|-webkit-font-smoothing|-moz-osx-font-smoothing|font-feature-settings|font-variant[a-z-]*|all)$/;
/** The spec 16 list, kept for server CSS. */
const LEGACY_INHERITED = /^(color|font|font-[a-z-]+|line-height|letter-spacing|word-spacing|text-align|text-align-last|text-transform|text-indent|text-shadow|text-rendering|white-space|direction|list-style|list-style-[a-z-]+|font-feature-settings|font-variant[a-z-]*)$/;
/** What a wrapper of a mount may set (spec 17, 4.1). */
const LAYOUT = /^(display|position|inset|inset-[a-z-]+|top|right|bottom|left|z-index|order|grid|grid-[a-z-]+|flex|flex-[a-z-]+|gap|row-gap|column-gap|place-[a-z-]+|align-[a-z-]+|justify-[a-z-]+|margin|margin-[a-z-]+|padding|padding-[a-z-]+|width|min-width|max-width|height|min-height|max-height|inline-size|block-size|min-inline-size|max-inline-size|min-block-size|max-block-size|aspect-ratio|box-sizing|container|container-[a-z-]+|isolation|scroll-margin|scroll-margin-[a-z-]+|scroll-padding|scroll-padding-[a-z-]+|scroll-snap-[a-z-]+|scroll-behavior)$/;
/** Allowed on the page root and on containers that do not directly hold a mount. */
const SURFACE = /^(background|background-[a-z-]+|border|border-[a-z-]+)$/;
const ROOT_TAGS = new Set(["html", "body", ":root"]);
const OWN_VARIABLE = /^--pg-[\w-]+$/;
const IMPORTANT = /!\s*important\s*$/i;
const ALLOWED_AT = /^(media|supports|container|layer|keyframes|-webkit-keyframes|font-face|property|charset|import)$/i;
const RECURSE_AT = /^(media|supports|container|layer)$/i;

/**
 * Class names that read as utility classes. Any of : [ ] / ! @ or & in a class
 * is a variant or arbitrary value; the rest are the common Tailwind families.
 */
const UTILITY_SYNTAX = /[:[\]/!@&]/;
const UTILITY_NAME = /^-?(?:flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|contents|table|flow-root|static|fixed|absolute|relative|sticky|visible|invisible|collapse|isolate|truncate|underline|overline|line-through|no-underline|uppercase|lowercase|capitalize|normal-case|italic|not-italic|antialiased|subpixel-antialiased|transform|transition|sr-only|not-sr-only|shadow|rounded|border|outline|ring|blur|grow|shrink|container|(?:m|p)[trblxyse]?-.+|(?:space|divide)-[xy]-.+|(?:gap|w|h|min-w|max-w|min-h|max-h|size|text|font|leading|tracking|bg|from|via|to|border|rounded|shadow|ring|outline|opacity|z|top|right|bottom|left|inset|start|end|items|justify|content|self|place|order|col|row|basis|grow|shrink|overflow|overscroll|whitespace|break|decoration|underline-offset|list|object|aspect|columns|float|clear|cursor|select|pointer-events|fill|stroke|accent|caret|scroll|snap|touch|will-change|appearance|resize|transition|duration|ease|delay|animate|translate|scale|rotate|skew|origin|backdrop|brightness|contrast|grayscale|invert|saturate|sepia|hue-rotate|drop-shadow|mix-blend|bg-blend|line-clamp|indent|align|tab|auto-cols|auto-rows|grid-cols|grid-rows|grid-flow|flex|divide|blur)-.+)$/;

interface Element {
  tag: string;
  classes: Set<string>;
  id?: string;
  nodeId?: string;
  style?: string;
  parent: Element | null;
  isMount: boolean;
  /** Wraps (is an ancestor of) at least one mount. */
  wrapsMount: boolean;
  /** Is the direct parent of a mount. */
  holdsMount: boolean;
  topLevel: boolean;
}

interface Structure {
  elements: Element[];
  ownClasses: Set<string>;
  ownIds: Set<string>;
  ownNodeIds: Set<string>;
}

function attr(node: PageElement, name: string): string | undefined {
  return node.attrs.find((item) => item.name === name)?.value;
}

function buildStructure(appModuleTs: string): Structure | null {
  const html = extractRenderedHtml(appModuleTs).join("");
  if (!html.trim()) return null;
  let nodes: PageNode[];
  try {
    nodes = parseHtmlFragment(html);
  } catch {
    return null;
  }
  const elements: Element[] = [];
  const ownClasses = new Set<string>();
  const ownIds = new Set<string>();
  const ownNodeIds = new Set<string>();
  const visit = (node: PageNode, parent: Element | null): void => {
    if (node.type !== "element") return;
    const classes = new Set((attr(node, "class") ?? "").split(/\s+/).filter(Boolean));
    const id = attr(node, "id");
    const nodeId = attr(node, "data-uiux-node");
    const style = attr(node, "style");
    const element: Element = {
      tag: node.tag.toLowerCase(),
      classes,
      ...(id ? { id } : {}),
      ...(nodeId ? { nodeId } : {}),
      ...(style ? { style } : {}),
      parent,
      isMount: node.attrs.some((item) => item.name === "data-uiux-mount"),
      wrapsMount: false,
      holdsMount: false,
      topLevel: parent === null,
    };
    for (const name of classes) ownClasses.add(name);
    if (id) ownIds.add(id);
    if (nodeId) ownNodeIds.add(nodeId);
    elements.push(element);
    if (element.isMount) {
      if (parent) parent.holdsMount = true;
      for (let up = parent; up; up = up.parent) up.wrapsMount = true;
    }
    for (const child of node.children) visit(child, element);
  };
  for (const node of nodes) visit(node, null);
  return { elements, ownClasses, ownIds, ownNodeIds };
}

export interface StyleRule {
  selectors: string[];
  declarations: Array<{ property: string; value: string }>;
}

export interface StyleSheetReading {
  rules: StyleRule[];
  /** At-rules other than the allowed ones, as `@name prelude`. */
  unsupportedAtRules: string[];
  /** Names registered with @property. */
  registeredProperties: string[];
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Split at top-level occurrences of `separator` (outside (), [] and strings). */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function parseDeclarations(body: string): StyleRule["declarations"] {
  return splitTopLevel(body, ";").flatMap((part) => {
    const colon = part.indexOf(":");
    if (colon < 0) return [];
    const rawProperty = part.slice(0, colon).trim();
    // Custom property names are case-sensitive; standard ones are not.
    const property = rawProperty.startsWith("--") ? rawProperty : rawProperty.toLowerCase();
    const value = part.slice(colon + 1).trim();
    return property && value ? [{ property, value }] : [];
  });
}

/** The declarations of a block, without its nested rules. */
function topLevelDeclarations(block: string): StyleRule["declarations"] {
  let text = "";
  let segment = "";
  let quote: string | null = null;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i]!;
    if (quote) {
      segment += ch;
      if (ch === "\\") {
        segment += block[i + 1] ?? "";
        i++;
      } else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      segment += ch;
    } else if (ch === "{") {
      segment = ""; // the prelude of a nested rule
      const close = matchBrace(block, i);
      i = close < 0 ? block.length : close;
    } else if (ch === ";") {
      text += `${segment};`;
      segment = "";
    } else segment += ch;
  }
  return parseDeclarations(text + segment);
}

function resolveNested(prelude: string, parents: string[] | null): string[] {
  const own = splitTopLevel(prelude, ",").map((item) => item.trim()).filter(Boolean);
  if (!parents) return own;
  return parents.flatMap((parent) => own.map((child) => (child.includes("&") ? child.replaceAll("&", parent) : `${parent} ${child}`)));
}

/** A selector list split at top-level commas, trimmed (the selectors G-MOTHER reports). */
export function splitSelectorList(prelude: string): string[] {
  return resolveNested(stripComments(prelude), null);
}

/** Nested selectors resolved against their parents the way G-MOTHER reads them. */
export function resolveNestedSelectors(prelude: string, parents: string[] | null): string[] {
  return resolveNested(stripComments(prelude), parents);
}

/** A small CSS reader: style rules (nesting flattened), recursing into grouping at-rules. */
export function readStyleSheet(css: string): StyleSheetReading {
  const text = stripComments(css);
  const rules: StyleRule[] = [];
  const unsupportedAtRules: string[] = [];
  const registeredProperties: string[] = [];
  const atName = (prelude: string): string => /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
  const walk = (input: string, parents: string[] | null): void => {
    if (parents) {
      const declarations = topLevelDeclarations(input);
      if (declarations.length > 0) rules.push({ selectors: parents, declarations });
    }
    let i = 0;
    while (i < input.length) {
      const open = findNext(input, "{", i);
      const semi = findNext(input, ";", i);
      if (semi >= 0 && (open < 0 || semi < open)) {
        // A declaration, or a statement at-rule such as @charset or @layer a, b;
        const statement = input.slice(i, semi).trim();
        if (statement.startsWith("@") && !ALLOWED_AT.test(atName(statement))) unsupportedAtRules.push(statement);
        i = semi + 1;
        continue;
      }
      if (open < 0) {
        const rest = input.slice(i).trim();
        if (rest.startsWith("@") && !ALLOWED_AT.test(atName(rest))) unsupportedAtRules.push(rest);
        return;
      }
      const prelude = input.slice(i, open).trim();
      const close = matchBrace(input, open);
      const body = input.slice(open + 1, close < 0 ? input.length : close);
      i = close < 0 ? input.length : close + 1;
      if (prelude.startsWith("@")) {
        const name = atName(prelude);
        if (RECURSE_AT.test(name)) walk(body, parents);
        else if (name === "property") registeredProperties.push(prelude.replace(/^@property\s*/i, "").trim());
        else if (!ALLOWED_AT.test(name)) unsupportedAtRules.push(prelude.replace(/\s+/g, " "));
        continue; // @keyframes and @font-face hold no page selectors
      }
      const selectors = resolveNested(prelude, parents);
      if (selectors.length > 0) walk(body, selectors);
    }
  };
  walk(text, null);
  return { rules, unsupportedAtRules, registeredProperties };
}

/** Style rules only (see readStyleSheet). */
export function parseStyleRules(css: string): StyleRule[] {
  return readStyleSheet(css).rules;
}

function findNext(text: string, ch: string, from: number): number {
  let quote: string | null = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === ch) return i;
  }
  return -1;
}

function matchBrace(text: string, open: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

interface Compound {
  raw: string;
  tag?: string;
  classes: string[];
  ids: string[];
  /** Values of [data-uiux-node="..."] tests. */
  nodeIds: string[];
  /** Mentions the mount element directly ([data-uiux-mount] or .uiux-host-root). */
  mountRef: boolean;
  /** Ends in ::before or ::after: the rule styles a generated box, not the element. */
  generated: boolean;
  /** The combinator joining this compound to the one before it (" " for descendant). */
  combinator?: " " | ">" | "+" | "~";
}

function unescapeIdent(name: string): string {
  return name.replace(/\\(.)/g, "$1");
}

/**
 * Split a selector into compounds. For matching, every combinator is treated as
 * an ancestor relation (conservative); the combinator itself is kept so that a
 * direct child of one of our own elements can count as our own element, and so
 * that a child or sibling selector that can land on a mount is caught.
 */
function compoundsOf(selector: string): Compound[] {
  const out: Array<{ raw: string; combinator?: Compound["combinator"] }> = [];
  let depth = 0;
  let current = "";
  let pending: Compound["combinator"] | undefined;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]!;
    if (ch === "\\" && i + 1 < selector.length) {
      current += ch + selector[i + 1];
      i++;
      continue;
    }
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (depth === 0 && (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")) {
      if (current) out.push({ raw: current, ...(out.length > 0 && pending ? { combinator: pending } : {}) });
      if (current) pending = undefined;
      current = "";
      if (ch === ">" || ch === "+" || ch === "~") pending = ch;
      else if (!pending && out.length > 0) pending = " ";
      continue;
    }
    current += ch;
  }
  if (current) out.push({ raw: current, ...(out.length > 0 && pending ? { combinator: pending } : {}) });
  return out.map(({ raw, combinator }) => {
    // Drop pseudo-classes/elements (with their arguments) and attribute tests for matching.
    const bare = raw.replace(/::?[a-zA-Z-]+(\((?:[^()]|\([^()]*\))*\))?/g, "").replace(/\[[^\]]*\]/g, "");
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*|\*)/.exec(bare);
    const classes = [...bare.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => unescapeIdent(m[1]!));
    const ids = [...bare.matchAll(/#((?:\\.|[\w-])+)/g)].map((m) => unescapeIdent(m[1]!));
    const nodeIds = [...raw.replace(/:[a-zA-Z-]+\((?:[^()]|\([^()]*\))*\)/g, "").matchAll(/\[\s*data-uiux-node\s*=\s*["']?([^"'\]\s]+)["']?\s*\]/g)].map((m) => m[1]!);
    const tag = tagMatch && tagMatch[1] !== "*" ? tagMatch[1]!.toLowerCase() : undefined;
    return {
      raw,
      ...(combinator ? { combinator } : {}),
      ...(tag ? { tag } : {}),
      classes,
      ids,
      nodeIds,
      mountRef: /\[\s*data-uiux-mount/.test(raw) || classes.includes("uiux-host-root"),
      generated: /::?(before|after)\b/i.test(raw),
    };
  });
}

function matches(compound: Compound, element: Element): boolean {
  if (compound.tag && compound.tag !== element.tag) return false;
  if (compound.classes.some((name) => !element.classes.has(name))) return false;
  if (compound.ids.some((id) => element.id !== id)) return false;
  if (compound.nodeIds.some((id) => element.nodeId !== id)) return false;
  return true;
}

/** Could this compound match the mount element (a div with only the mount class)? */
function couldBeMount(compound: Compound): boolean {
  return (!compound.tag || compound.tag === "div")
    && compound.ids.length === 0
    && compound.nodeIds.length === 0
    && compound.classes.every((name) => name === "uiux-host-root");
}

function isRootCompound(compound: Compound): boolean {
  return ROOT_TAGS.has(compound.raw.toLowerCase());
}

function isTokenValue(value: string): boolean {
  return /^var\(--[\w-]+/.test(value.replace(IMPORTANT, "").trim());
}

/** A class in markup that reads as a utility class. */
export function looksLikeUtilityClass(name: string): boolean {
  return UTILITY_SYNTAX.test(name) || UTILITY_NAME.test(name);
}

/** Classes named in any selector of the stylesheet, including inside :not() and :is(). */
function definedClasses(rules: StyleRule[]): Set<string> {
  const names = new Set<string>();
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      for (const match of selector.matchAll(/\.((?:\\.|[\w-])+)/g)) names.add(unescapeIdent(match[1]!));
    }
  }
  return names;
}

export const MOTHER_GATE_HINT = "Mother components are placed, never restyled. Target only classes or ids of your own elements; never select the mount root or its contents, bare elements/attributes/universals or unsafe child/sibling selectors. Wrappers may set layout, plus explicit overflow:auto/scroll or overflow-x/overflow-y:auto/scroll on proven page-owned scroll containers; no clipping, opacity, filter or transform. Close a mobile panel with its own display:none state, open it with display:flex/grid, and make state selectors more specific than base/media rules. Behavioral CSS is not silently deleted by automatic repair. Background/border belong only on the page root or a container not directly holding a placeholder. Only the page root may set base text styles, as var(--token). Define only --pg-* variables; no !important, style/link elements, utility classes or script styling. Use @media, @supports, @container, @layer, @keyframes or @font-face. Save only the corrected part and resubmit.";

/** One line per issue: what it is about, then its rule. */
export function describeMotherIssue(item: MotherIssue): string {
  return `${item.selector ?? item.property ?? item.detail ?? "markup"}: ${item.ruleId}`;
}

export function motherIntegrityError(namespace: string, issues: MotherIssue[], nodeId?: string): ComposerError {
  return new ComposerError({
    code: "ERR_GATE_MOTHER_INTEGRITY",
    ownerModule: "GATE",
    faultDomain: "quality_gate",
    httpStatus: 422,
    message: "The page would restyle a mounted mother component, so it was not delivered.",
    targetRef: { namespace, ...(nodeId ? { nodeId } : {}), gateId: "G-MOTHER" },
    suggestedAction: "Retry the request; mother components may only be placed and extended, never restyled.",
    issues: issues.map(describeMotherIssue),
  });
}

export function checkMotherIntegrity(css: string, appModuleTs: string, options: MotherCheckOptions = {}): MotherIssue[] {
  const model = (options.source ?? "model") === "model";
  const structure = buildStructure(appModuleTs);
  const issues: MotherIssue[] = [];
  const add = (ruleId: MotherRule, extra: { selector?: string; property?: string; detail?: string } = {}): void => {
    if (issues.some((item) => item.ruleId === ruleId && item.selector === extra.selector && item.property === extra.property && item.detail === extra.detail)) return;
    issues.push({ ruleId, ...extra, message: MESSAGES[ruleId] });
  };
  const inheritedRe = model ? INHERITED : LEGACY_INHERITED;
  const elements = structure?.elements ?? [];
  const wrappers = elements.filter((element) => element.isMount || element.wrapsMount);
  const mounts = elements.filter((element) => element.isMount);
  const sheet = readStyleSheet(css);

  // `uiux-` classes belong to the page shell and the mount runtime (trigger buttons, failure state).
  const ownCompound = (compound: Compound): boolean => compound.classes.some((name) => name.startsWith("uiux-") && name !== "uiux-host-root")
    || (structure
      ? compound.classes.some((name) => structure.ownClasses.has(name) && name !== "uiux-host-root")
        || compound.ids.some((id) => structure.ownIds.has(id))
        || compound.nodeIds.some((id) => structure.ownNodeIds.has(id))
      : false);
  /**
   * For wrapper checks a class that the markup never uses is a state class the
   * script toggles, so it does not stop a match (`.node.is-open` is `.node`).
   * Unknown `uiux-` classes are runtime classes on non-wrapper elements.
   */
  const matchesLoose = (compound: Compound, element: Element): boolean => {
    if (compound.tag && compound.tag !== element.tag) return false;
    if (compound.classes.some((name) => !element.classes.has(name) && (name.startsWith("uiux-") || (structure?.ownClasses.has(name) ?? true)))) return false;
    if (compound.ids.some((id) => element.id !== id)) return false;
    if (compound.nodeIds.some((id) => element.nodeId !== id)) return false;
    return true;
  };
  /**
   * An ancestor compound that matches nothing in the markup is outside it: html,
   * body or the host app, so it may hold a mount. Server CSS knows its own
   * runtime classes, so only model CSS gets this reading.
   */
  const outside = (compound: Compound): boolean => model && (isRootCompound(compound) || !elements.some((element) => matchesLoose(compound, element)));

  if (model) {
    for (const atRule of sheet.unsupportedAtRules) add("unsupported-at-rule", { detail: atRule.length > 80 ? `${atRule.slice(0, 77)}...` : atRule });
    for (const name of sheet.registeredProperties) if (!OWN_VARIABLE.test(name)) add("redefines-token", { selector: `@property ${name}`, property: name });
  }

  for (const rule of sheet.rules) {
    for (const selector of rule.selectors) {
      const compounds = compoundsOf(selector);
      if (compounds.length === 0) continue;
      const target = compounds[compounds.length - 1]!;
      const ancestors = compounds.slice(0, -1);
      // 1. Anything after the mount element in a chain lives inside the mother component.
      const throughMount = ancestors.some((compound) => compound.mountRef
        || (!isRootCompound(compound) && mounts.some((element) => matches(compound, element))));
      if (throughMount) {
        add("reaches-inside-mount", { selector });
        continue;
      }
      // 2. The mount element itself: named, or reachable by a child or sibling selector.
      if (target.mountRef) {
        add("styles-mount-root", { selector });
        continue;
      }
      const previous = ancestors[ancestors.length - 1];
      if (structure && previous && couldBeMount(target) && !ownCompound(target) && target.combinator && target.combinator !== " ") {
        const reachesMount = outside(previous) || mounts.some((mount) => target.combinator === ">"
          ? Boolean(mount.parent && matchesLoose(previous, mount.parent))
          : elements.some((element) => element !== mount && element.parent === mount.parent && matchesLoose(previous, element)));
        if (reachesMount) {
          add("styles-mount-root", { selector });
          continue;
        }
      }
      const root = compounds.length === 1 && isRootCompound(target);
      // 3. The target must be an element of our own markup.
      // A direct child of one of our own non-mount elements is ours too: a mounted
      // component's elements are children of the mount element, never of a wrapper.
      const ownChild = Boolean(structure && previous && target.combinator === ">" && ownCompound(previous) && !previous.mountRef
        && !mounts.some((element) => matches(previous, element)));
      const ownTarget = ownCompound(target) || ownChild;
      if (!root && !ownTarget) {
        const underWrapper = ancestors.length === 0
          || !structure
          || ancestors.some((compound) => outside(compound) || wrappers.some((element) => matchesLoose(compound, element)));
        if (underWrapper) {
          add("untargeted-selector", { selector });
          continue;
        }
      }
      // 4. Declarations anywhere: custom properties and !important (model CSS only).
      if (model) {
        for (const item of rule.declarations) {
          if (item.property.startsWith("--") && !OWN_VARIABLE.test(item.property)) add("redefines-token", { selector, property: item.property });
          if (IMPORTANT.test(item.value)) add("important", { selector, property: item.property });
        }
      }
      if (target.generated) continue; // ::before / ::after style a generated box, not the wrapper
      // 5. What lands on a wrapper of a mount.
      const matched = root ? [] : elements.filter((element) => matchesLoose(target, element)
        && (ancestors.length === 0 || ancestors.every((compound) => {
          if (outside(compound)) return true;
          for (let up = element.parent; up; up = up.parent) if (matchesLoose(compound, up)) return true;
          return false;
        })));
      const hitWrappers = matched.filter((element) => element.wrapsMount && !element.isMount);
      if (!root && hitWrappers.length === 0) continue;
      const rootLevel = root || hitWrappers.every((element) => element.topLevel);
      for (const item of rule.declarations) {
        if (item.property.startsWith("--")) continue;
        if (inheritedRe.test(item.property)) {
          if (rootLevel && isTokenValue(item.value)) continue;
          add("inherited-text-on-wrapper", { selector, property: item.property });
          continue;
        }
        if (!model || LAYOUT.test(item.property)) continue;
        if (!root && ownTarget && hitWrappers.length > 0 && isPageScroll(item.property, item.value)) continue;
        if (SURFACE.test(item.property) && (root || hitWrappers.every((element) => element.topLevel || !element.holdsMount))) continue;
        add("wrapper-non-layout", { selector, property: item.property });
      }
    }
  }

  // Inline styles in the markup.
  for (const element of elements) {
    if (!element.style || element.isMount) continue;
    for (const item of parseDeclarations(element.style)) {
      if (model && item.property.startsWith("--") && !OWN_VARIABLE.test(item.property)) add("redefines-token", { property: item.property, detail: "inline style" });
      if (model && IMPORTANT.test(item.value)) add("important", { property: item.property, detail: "inline style" });
      if (!element.wrapsMount || item.property.startsWith("--")) continue;
      if (inheritedRe.test(item.property)) {
        if (element.topLevel && isTokenValue(item.value)) continue;
        add("inline-text-on-wrapper", { property: item.property });
        continue;
      }
      if (!model || LAYOUT.test(item.property)) continue;
      if (isPageScroll(item.property, item.value)) continue;
      if (SURFACE.test(item.property) && (element.topLevel || !element.holdsMount)) continue;
      add("wrapper-non-layout", { property: item.property, detail: "inline style" });
    }
  }

  if (!model) return issues;

  // Markup: no <style> or <link>, no utility classes.
  if (elements.some((element) => element.tag === "style" || element.tag === "link") || /<\s*(style|link)\b/i.test(appModuleTs)) {
    add("style-element", { detail: "<style>" });
  }
  const defined = definedClasses(sheet.rules);
  for (const element of elements) {
    if (element.isMount) continue;
    for (const name of element.classes) {
      if (name.startsWith("uiux-")) continue;
      const reaching = /[&*]/.test(name);
      if (reaching || (looksLikeUtilityClass(name) && !defined.has(name))) add("utility-class", { detail: name });
    }
  }

  for (const item of scanMotherScript(appModuleTs, structure)) add(item.ruleId, { detail: item.detail });
  return issues;
}

/* ------------------------------------------------------------------ */
/* Script rules (spec 17, 4.5): a static approximation on the TS AST. */

const STYLESHEET_MEMBERS = new Set(["adoptedStyleSheets", "insertRule", "styleSheets", "cssText", "replaceSync"]);
const QUERY_METHODS = new Set(["querySelector", "querySelectorAll", "closest", "matches"]);
const CLASS_WRITE_METHODS = new Set(["add", "toggle", "replace"]);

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
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current) || ts.isAsExpression(current)) current = current.expression;
  return current;
}

function literalText(node: ts.Expression | undefined): string | undefined {
  if (!node) return undefined;
  const inner = unwrap(node);
  return ts.isStringLiteralLike(inner) ? inner.text : undefined;
}

function isDocumentLike(node: ts.Expression | undefined): boolean {
  if (!node) return false;
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner.text === "document";
  const name = propertyName(inner);
  if (name === "document" || name === "ownerDocument") return true;
  return (name === "body" || name === "documentElement") && isDocumentLike(accessTarget(inner));
}

/** Scan the app module for script that styles or reaches into a mount. */
function scanMotherScript(source: string, structure: Structure | null): Array<{ ruleId: MotherRule; detail: string }> {
  const found: Array<{ ruleId: MotherRule; detail: string }> = [];
  const add = (ruleId: MotherRule, detail: string): void => {
    if (!found.some((item) => item.ruleId === ruleId && item.detail === detail)) found.push({ ruleId, detail });
  };
  let file: ts.SourceFile;
  try {
    file = ts.createSourceFile("app-module.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  } catch {
    return found;
  }
  const own = (selector: string): boolean => {
    if (/uiux-host-root|data-uiux-mount/.test(selector)) return false;
    return splitTopLevel(selector, ",").every((part) => {
      const compounds = compoundsOf(part.trim());
      const last = compounds[compounds.length - 1];
      if (!last || !structure) return false;
      return last.classes.some((name) => (structure.ownClasses.has(name) || name.startsWith("uiux-")) && name !== "uiux-host-root")
        || last.ids.some((id) => structure.ownIds.has(id))
        || last.nodeIds.some((id) => structure.ownNodeIds.has(id));
    });
  };
  // Variables holding elements the module made itself with createElement.
  const created = new Set<string>();
  const isCreateCall = (node: ts.Expression | undefined): boolean => {
    if (!node) return false;
    const inner = unwrap(node);
    return ts.isCallExpression(inner) && propertyName(unwrap(inner.expression)) === "createElement";
  };
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isCreateCall(node.initializer)) created.add(node.name.text);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && isCreateCall(node.right)) created.add(node.left.text);
    ts.forEachChild(node, collect);
  };
  collect(file);
  const isCreated = (node: ts.Expression | undefined): boolean => {
    if (!node) return false;
    const inner = unwrap(node);
    return (ts.isIdentifier(inner) && created.has(inner.text)) || isCreateCall(inner);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(unwrap(node.expression)) && (unwrap(node.expression) as ts.Identifier).text === "CSSStyleSheet") {
      add("script-style-injection", "new CSSStyleSheet");
    }
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))) {
      const name = propertyName(node);
      if (name && STYLESHEET_MEMBERS.has(name)) add("script-style-injection", name);
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      const member = propertyName(callee);
      const receiver = accessTarget(callee);
      const first = node.arguments[0];
      if (member === "createElement" || member === "createElementNS") {
        const tag = literalText(node.arguments[member === "createElementNS" ? 1 : 0]);
        if (tag && /^\s*(style|link)\s*$/i.test(tag)) add("script-style-injection", `createElement("${tag.trim()}")`);
      }
      if (member && QUERY_METHODS.has(member)) {
        const selector = literalText(first);
        if (member !== "closest" && member !== "matches" && isDocumentLike(receiver)) add("script-query", `document.${member}`);
        else if (selector === undefined) add("script-query", `${member}(non-literal)`);
        else if (!own(selector)) add("script-query", `${member}("${selector.length > 60 ? `${selector.slice(0, 57)}...` : selector}")`);
      }
      if (member === "getElementsByTagName" || member === "getElementsByName" || member === "getElementsByTagNameNS") add("script-query", member);
      if (member === "getElementsByClassName") {
        const names = literalText(first);
        if (names === undefined || names.split(/\s+/).filter(Boolean).some((name) => !structure?.ownClasses.has(name) || name === "uiux-host-root")) {
          add("script-query", "getElementsByClassName");
        }
      }
      if (member === "setAttribute") {
        const name = literalText(first)?.toLowerCase();
        if ((name === "class" || name === "style") && !isCreated(receiver)) add("script-restyle", `setAttribute("${name}")`);
      }
      if (member === "setProperty" && receiver && propertyName(unwrap(receiver)) === "style") {
        const name = literalText(first);
        const ownVariable = name !== undefined && OWN_VARIABLE.test(name);
        const onCreated = isCreated(accessTarget(unwrap(receiver)));
        if (!ownVariable && (name === undefined || name.startsWith("--") || !onCreated)) {
          add("script-restyle", `style.setProperty(${name ? `"${name}"` : "non-literal"})`);
        }
      }
      if (member && CLASS_WRITE_METHODS.has(member) && receiver && propertyName(unwrap(receiver)) === "classList") {
        const names = member === "toggle" ? [node.arguments[0]] : [...node.arguments];
        for (const arg of names) {
          const text = literalText(arg);
          if (text === undefined) {
            if (!isCreated(accessTarget(unwrap(receiver)))) add("script-restyle", `classList.${member}(non-literal)`);
          } else if (text.split(/\s+/).some((name) => looksLikeUtilityClass(name) && !name.startsWith("uiux-"))) {
            add("script-restyle", `classList.${member}("${text}")`);
          }
        }
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const left = unwrap(node.left);
      if (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) {
        const name = propertyName(left);
        const holder = accessTarget(left);
        if (name === "className" && !isCreated(holder)) add("script-restyle", "className");
        else if (name === "style" && !isCreated(holder)) add("script-restyle", "style");
        else if (holder && propertyName(unwrap(holder)) === "style" && !isCreated(accessTarget(unwrap(holder)))) add("script-restyle", `style.${name ?? "[...]"}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
