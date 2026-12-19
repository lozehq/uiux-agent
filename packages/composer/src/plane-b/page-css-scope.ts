import postcss, { type AtRule, type ChildNode, type Container, type Root, type Rule } from "postcss";
import selectorParser from "postcss-selector-parser";
import { describeMotherIssue, resolveNestedSelectors, splitSelectorList, type MotherIssue } from "../gates/g-mother.js";
import { isBehavioralCss } from "../gates/page-layout.js";

/**
 * Spec 17, layer 1: structural isolation of page CSS. Every selector the model
 * wrote is rewritten so that it only matches inside the page root and never on
 * or inside a mount:
 *
 *   S  ->  :where(ROOT) S:not(.uiux-host-root, .uiux-host-root *)
 *
 * `:where()` adds no specificity and `:not()` adds (0,1,0) to every rule, so the
 * page's own rules keep their order among themselves. A leading html, body or
 * :root compound stays in front of the root (`html.dark .a` ->
 * `html.dark :where(ROOT) .a...`), and a selector that is only such a compound
 * becomes the root itself. Custom properties on those root selectors stay on
 * the original selector, so token defaults still reach portals on body. The
 * export turns that off (`globalCustomProperties: false`): there the page sits
 * inside someone else's app, and a global `--font-sans` would restyle it.
 * CSS nesting is flattened first. @media, @supports, @container and @layer
 * are rewritten inside; @keyframes, @font-face, @property, @charset and
 * @import are kept as they are; any other at-rule is dropped. The stored
 * output keeps the model's own CSS; this runs only where the page is served
 * (preview bundle and host export), so patches and traces see the original.
 */

export const MOUNT_EXCLUSION = ":not(.uiux-host-root, .uiux-host-root *)";
/** Mount runtime trigger buttons sit inside the mount element but belong to the page. */
const TRIGGER_CLASS = "uiux-host-trigger";
const RECURSE_AT = /^(media|supports|container|layer)$/i;
const KEEP_AT = /^(keyframes|-webkit-keyframes|-moz-keyframes|font-face|property|charset|import)$/i;
const ROOT_TAGS = new Set(["html", "body"]);
const LEGACY_PSEUDO_ELEMENTS = new Set([":before", ":after", ":first-line", ":first-letter"]);

export interface PageCssScopeOptions {
  /** Selector of the page root: `#uiux-app` in the preview, `.uiux-export-root` in the export. */
  root: string;
  /**
   * Keep custom properties on bare html / body / :root global (default true).
   * With false they move onto the root too: `:root` ones onto ROOT itself, so
   * they keep (0,1,0) and still follow the token block, html / body ones onto
   * `:where(ROOT)`.
   */
  globalCustomProperties?: boolean;
}

export class PageCssScopeError extends Error {}

function parse(css: string): Root {
  try {
    return postcss.parse(css);
  } catch (error) {
    throw new PageCssScopeError(`Page CSS could not be parsed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/* ------------------------------------------------------------------ */
/* Flattening CSS nesting.                                            */

function declarationsOnly(rule: Rule, selectors: string[]): Rule | null {
  const decls = (rule.nodes ?? []).filter((node) => node.type === "decl" || node.type === "comment");
  if (!decls.some((node) => node.type === "decl")) return null;
  const copy = rule.clone({ nodes: [] });
  copy.selector = selectors.join(", ");
  copy.raws.semicolon = true;
  for (const node of decls) copy.append(node.clone());
  return copy;
}

/** One style rule, with its nested rules and nested grouping at-rules hoisted out. */
function flattenRule(rule: Rule, parents: string[] | null): ChildNode[] {
  const selectors = resolveNestedSelectors(rule.selector, parents);
  if (selectors.length === 0) return [];
  const out: ChildNode[] = [];
  const own = declarationsOnly(rule, selectors);
  if (own) out.push(own);
  for (const child of rule.nodes ?? []) {
    if (child.type === "rule") out.push(...flattenRule(child, selectors));
    else if (child.type === "atrule" && RECURSE_AT.test(child.name)) {
      const group = child.clone({ nodes: [] });
      const inner = postcss.rule({ selector: selectors.join(", ") });
      for (const node of child.nodes ?? []) {
        if (node.type === "decl") inner.append(node.clone());
        else if (node.type === "rule") group.append(...flattenRule(node, selectors));
        else if (node.type === "atrule" && RECURSE_AT.test(node.name)) {
          const wrapper = postcss.rule({ selector: "&" });
          wrapper.append(node.clone());
          group.append(...flattenRule(wrapper, selectors));
        }
      }
      if ((inner.nodes ?? []).length > 0) group.prepend(inner);
      if ((group.nodes ?? []).length > 0) out.push(group);
    }
    // Other at-rules nested in a style rule are dropped (the gate reports them).
  }
  return out;
}

function flattenContainer(container: Container): void {
  for (const node of [...(container.nodes ?? [])]) {
    if (node.type === "rule") {
      const flat = flattenRule(node, null);
      if (flat.length === 0) node.remove();
      else node.replaceWith(...flat);
    } else if (node.type === "atrule" && RECURSE_AT.test(node.name) && node.nodes) {
      flattenContainer(node);
    }
  }
}

/** The stylesheet with CSS nesting flattened; selectors are the ones G-MOTHER reports. */
export function flattenPageCss(css: string): string {
  const root = parse(css);
  flattenContainer(root);
  return root.toString();
}

/* ------------------------------------------------------------------ */
/* Selector rewrite.                                                  */

function isRootCompoundNodes(nodes: selectorParser.Node[]): boolean {
  const first = nodes[0];
  if (!first) return false;
  if (first.type === "tag") return ROOT_TAGS.has(first.value.toLowerCase());
  return first.type === "pseudo" && first.value.toLowerCase() === ":root";
}

function isPseudoElement(node: selectorParser.Node): boolean {
  return node.type === "pseudo" && (node.value.startsWith("::") || LEGACY_PSEUDO_ELEMENTS.has(node.value.toLowerCase()));
}

/** Split a parsed selector into compounds and the combinators between them. */
function compounds(selector: selectorParser.Selector): { parts: selectorParser.Node[][]; combinators: selectorParser.Combinator[] } {
  const parts: selectorParser.Node[][] = [[]];
  const combinators: selectorParser.Combinator[] = [];
  for (const node of selector.nodes) {
    if (node.type === "combinator") {
      combinators.push(node);
      parts.push([]);
    } else if (node.type !== "comment") parts[parts.length - 1]!.push(node);
  }
  return { parts, combinators };
}

function compoundText(nodes: selectorParser.Node[]): string {
  return nodes.map((node) => node.toString().trim()).join("");
}

function combinatorText(node: selectorParser.Combinator): string {
  const value = node.value.trim();
  return value ? ` ${value} ` : " ";
}

/** Rewrite one complex selector (no top-level commas). Returns null when it cannot be read. */
export function scopeSelector(selector: string, options: PageCssScopeOptions): string | null {
  let parsed: selectorParser.Root;
  try {
    parsed = selectorParser().astSync(selector);
  } catch {
    return null;
  }
  const scope = `:where(${options.root})`;
  const out: string[] = [];
  for (const complex of parsed.nodes) {
    const { parts, combinators } = compounds(complex);
    if (parts.some((part) => part.length === 0)) return null; // leading, trailing or doubled combinator
    // Leading html / body / :root compounds stay in front of the page root.
    let lead = 0;
    while (lead < parts.length && isRootCompoundNodes(parts[lead]!)) lead++;
    // A bare html, body or :root adds nothing in front of the root; a qualified one (html.dark) stays.
    const head = parts.slice(0, lead).filter((part) => part.length > 1);
    const headText = head.map(compoundText).join(" ");
    const rest = parts.slice(lead);
    if (rest.length === 0) {
      out.push(headText ? `${headText} ${scope}` : scope);
      continue;
    }
    const restCombinators = combinators.slice(lead);
    const last = rest[rest.length - 1]!;
    const pseudoAt = last.findIndex(isPseudoElement);
    const trigger = last.some((node) => node.type === "class" && node.value === TRIGGER_CLASS);
    const exclusion = trigger ? ":not(.uiux-host-root)" : MOUNT_EXCLUSION;
    const lastText = pseudoAt < 0
      ? `${compoundText(last)}${exclusion}`
      : `${compoundText(last.slice(0, pseudoAt))}${exclusion}${compoundText(last.slice(pseudoAt))}`;
    let text = "";
    rest.forEach((part, index) => {
      if (index > 0) text += combinatorText(restCombinators[index - 1]!);
      text += index === rest.length - 1 ? lastText : compoundText(part);
    });
    out.push(`${headText ? `${headText} ` : ""}${scope} ${text}`);
  }
  return out.join(", ");
}

function isRootOnlySelector(selector: string): boolean {
  return /^(html|body|:root)$/i.test(selector.trim());
}

function scopeRule(rule: Rule, options: PageCssScopeOptions): void {
  const selectors = splitSelectorList(rule.selector);
  // Custom properties on html / body / :root stay global (token defaults reach portals on body).
  const rootOnly = selectors.filter(isRootOnlySelector);
  const customs = (rule.nodes ?? []).filter((node) => node.type === "decl" && node.prop.startsWith("--"));
  if (rootOnly.length > 0 && customs.length > 0) {
    const global = rule.clone({ nodes: [] });
    global.selector = options.globalCustomProperties === false
      ? (rootOnly.some((selector) => /^:root$/i.test(selector.trim())) ? options.root : `:where(${options.root})`)
      : rootOnly.join(", ");
    for (const node of customs) global.append(node.clone());
    rule.before(global);
    for (const node of customs) node.remove();
  }
  const scoped = selectors.map((selector) => scopeSelector(selector, options)).filter((item): item is string => Boolean(item));
  if (scoped.length === 0 || !(rule.nodes ?? []).some((node) => node.type === "decl")) {
    rule.remove();
    return;
  }
  rule.selector = scoped.join(", ");
}

function scopeContainer(container: Container, options: PageCssScopeOptions): void {
  for (const node of [...(container.nodes ?? [])]) {
    if (node.type === "rule") scopeRule(node, options);
    else if (node.type === "atrule") {
      const at = node as AtRule;
      if (RECURSE_AT.test(at.name)) {
        if (at.nodes) scopeContainer(at, options);
      } else if (!KEEP_AT.test(at.name)) at.remove();
    }
  }
}

/** Rewrite page CSS so it cannot match on or inside a mount, nor outside the page root. */
export function scopePageCss(css: string, options: PageCssScopeOptions): string {
  if (!css.trim()) return css;
  const root = parse(css);
  flattenContainer(root);
  scopeContainer(root, options);
  return root.toString();
}

/* ------------------------------------------------------------------ */
/* Salvage after self-repair runs out (spec 17, section 6).            */

const SELECTOR_RULES = new Set(["reaches-inside-mount", "untargeted-selector", "styles-mount-root"]);
const DECLARATION_RULES = new Set(["inherited-text-on-wrapper", "wrapper-non-layout", "redefines-token", "important"]);

function normalize(selector: string): string {
  return selector.replace(/\s+/g, " ").trim();
}

export interface MotherSalvage {
  css: string;
  /** What was removed, one line per issue (selector or property, then rule). */
  removed: string[];
}

/**
 * Remove what G-MOTHER reported from page CSS: whole selectors for selector
 * rules, the reported declarations for declaration rules, and unsupported
 * at-rules. Returns null when an issue is not in the CSS (markup, inline
 * styles, script), or removal would change functional layout/visibility.
 */
export function stripMotherViolations(css: string, issues: MotherIssue[]): MotherSalvage | null {
  if (issues.length === 0) return { css, removed: [] };
  const cssIssue = (item: MotherIssue): boolean => item.detail !== "inline style"
    && (SELECTOR_RULES.has(item.ruleId) || DECLARATION_RULES.has(item.ruleId) || item.ruleId === "unsupported-at-rule");
  if (!issues.every(cssIssue)) return null;
  const root = parse(css);
  flattenContainer(root);
  const dropSelectors = new Set(issues.filter((item) => SELECTOR_RULES.has(item.ruleId) && item.selector).map((item) => normalize(item.selector!)));
  const dropDeclarations = issues.filter((item) => DECLARATION_RULES.has(item.ruleId) && item.selector && item.property)
    .map((item) => ({ selector: normalize(item.selector!), property: item.property! }));
  const dropProperties = new Set(issues.filter((item) => item.ruleId === "redefines-token" && item.selector?.startsWith("@property")).map((item) => item.property!));
  let changesBehavior = false;
  root.walkRules(rule => {
    const keys = splitSelectorList(rule.selector).map(normalize);
    rule.walkDecls(decl => {
      if (!isBehavioralCss(decl.prop)) return;
      if (keys.some(key => dropSelectors.has(key))
        || dropDeclarations.some(item => keys.includes(item.selector) && item.property === decl.prop.toLowerCase())) {
        changesBehavior = true;
      }
    });
  });
  root.walkAtRules(at => {
    if (!RECURSE_AT.test(at.name) && !KEEP_AT.test(at.name)) {
      at.walkDecls(decl => { if (isBehavioralCss(decl.prop)) changesBehavior = true; });
    }
  });
  if (changesBehavior) return null;
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test((rule.parent as AtRule).name)) return;
    const selectors = splitSelectorList(rule.selector);
    const keys = selectors.map(normalize);
    const kept = selectors.filter((_, index) => !dropSelectors.has(keys[index]!));
    if (kept.length === 0) {
      rule.remove();
      return;
    }
    if (kept.length !== selectors.length) rule.selector = kept.join(", ");
    rule.walkDecls((decl) => {
      const prop = decl.prop.startsWith("--") ? decl.prop : decl.prop.toLowerCase();
      if (dropDeclarations.some((item) => item.property === prop && keys.includes(item.selector))) decl.remove();
    });
    if (!(rule.nodes ?? []).some((node) => node.type === "decl")) rule.remove();
  });
  root.walkAtRules((at) => {
    if (at.name.toLowerCase() === "property" && dropProperties.has(at.params.trim())) at.remove();
    else if (!RECURSE_AT.test(at.name) && !KEEP_AT.test(at.name)) at.remove();
  });
  return { css: root.toString(), removed: issues.map(describeMotherIssue) };
}
