const MAX_SCOPED_CSS_BYTES = 24 * 1024;
const ALLOWED_GROUP_AT_RULES = new Set(["media", "supports", "container"]);

const MARKER_SPOOF_PATTERN = /uiux-node-css:(?:start|end)\b/i;
const HTML_BREAKOUT_PATTERN = /<\/style|<script/i;
/** Dangerous CSS values. Also used by the GATE G2 CSS scan, so the rule lives in one place. */
export const DANGEROUS_VALUE_PATTERN =
  // `behavior` only as the whole (old IE) property name: scroll-behavior and overscroll-behavior are ordinary CSS.
  /javascript\s*:|\bexpression\s*\(|-moz-binding\s*:|(?<![\w-])behavior\s*:/i;
const FORBIDDEN_PSEUDO_PATTERN =
  /:(?:has|root|host|host-context|matches|-webkit-any|-moz-any)\b|::slotted\b/i;
const DATA_UIUX_NODE_ATTR_NAME = /^data-uiux-node$/i;

export interface ScopedCssValidationResult {
  valid: boolean;
  violations: string[];
}

export interface ScopedNodeCssBlock {
  nodeId: string;
  body: string;
  start: number;
  end: number;
}

export interface ExtractScopedNodeCssResult {
  found: boolean;
  body?: string;
  start?: number;
  end?: number;
}

export type UpsertScopedNodeCssResult =
  | { ok: true; css: string; changed: boolean }
  | { ok: false; violations: string[] };

export interface ScopedCssDiffResult {
  valid: boolean;
  changed: boolean;
  violations: string[];
}

function formatStartMarker(nodeId: string): string {
  return `/* uiux-node-css:start ${nodeId} */`;
}

function formatEndMarker(nodeId: string): string {
  return `/* uiux-node-css:end ${nodeId} */`;
}

function isValidNodeIdForMarker(nodeId: string): boolean {
  return (
    nodeId.length > 0 &&
    !nodeId.includes("*/") &&
    !nodeId.includes("/*") &&
    !/[\r\n]/.test(nodeId)
  );
}

/**
 * Strip CSS comments while preserving strings and detecting unterminated
 * comments or strings.
 */
function stripCommentsAndValidateLexical(
  css: string,
): { ok: true; text: string } | { ok: false; violation: string } {
  let out = "";
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let i = 0;

  while (i < css.length) {
    const ch = css[i]!;
    if (quote) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = undefined;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) {
        return { ok: false, violation: "Scoped nodeCss contains an unterminated CSS comment." };
      }
      out += " ";
      i = end + 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  if (quote) {
    return { ok: false, violation: "Scoped nodeCss contains an unterminated string literal." };
  }
  return { ok: true, text: out };
}

function splitTopLevelCommas(selectorList: string): string[] | null {
  const items: string[] = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: '"' | "'" | undefined;
  let escaped = false;

  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i]!;
    if (quote) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) return null;
      current += ch;
      continue;
    }
    if (ch === "[") {
      bracketDepth += 1;
      current += ch;
      continue;
    }
    if (ch === "]") {
      bracketDepth -= 1;
      if (bracketDepth < 0) return null;
      current += ch;
      continue;
    }
    if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      items.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }

  if (quote || parenDepth !== 0 || bracketDepth !== 0) {
    return null;
  }
  items.push(current.trim());
  return items;
}

interface ParsedComplexSelector {
  compounds: string[];
  combinators: Array<" " | ">" | "+" | "~">;
}

function parseComplexSelector(selector: string): ParsedComplexSelector | null {
  const compounds: string[] = [];
  const combinators: Array<" " | ">" | "+" | "~"> = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let pendingSpace = false;

  const trimmed = selector.trim();
  if (!trimmed) return null;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (quote) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (pendingSpace && current) {
        compounds.push(current);
        combinators.push(" ");
        current = "";
        pendingSpace = false;
      }
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      if (pendingSpace && current) {
        compounds.push(current);
        combinators.push(" ");
        current = "";
        pendingSpace = false;
      }
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) return null;
      current += ch;
      continue;
    }
    if (ch === "[") {
      if (pendingSpace && current) {
        compounds.push(current);
        combinators.push(" ");
        current = "";
        pendingSpace = false;
      }
      bracketDepth += 1;
      current += ch;
      continue;
    }
    if (ch === "]") {
      bracketDepth -= 1;
      if (bracketDepth < 0) return null;
      current += ch;
      continue;
    }

    if (parenDepth === 0 && bracketDepth === 0) {
      if (/\s/.test(ch)) {
        if (current) pendingSpace = true;
        continue;
      }
      if (ch === ">" || ch === "+" || ch === "~") {
        if (!current) return null;
        compounds.push(current);
        combinators.push(ch);
        current = "";
        pendingSpace = false;
        continue;
      }
    }

    if (pendingSpace && current) {
      compounds.push(current);
      combinators.push(" ");
      current = "";
      pendingSpace = false;
    }
    current += ch;
  }

  if (quote || parenDepth !== 0 || bracketDepth !== 0 || !current) {
    return null;
  }
  compounds.push(current);
  return { compounds, combinators };
}

interface AttributeToken {
  raw: string;
  topLevel: boolean;
}

function extractAttributeTokens(compound: string): AttributeToken[] | null {
  const tokens: AttributeToken[] = [];
  let parenDepth = 0;
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let i = 0;

  while (i < compound.length) {
    const ch = compound[i]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      i += 1;
      continue;
    }
    if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) return null;
      i += 1;
      continue;
    }
    if (ch === "[") {
      const start = i;
      let innerQuote: '"' | "'" | undefined;
      let innerEscaped = false;
      i += 1;
      while (i < compound.length) {
        const inner = compound[i]!;
        if (innerQuote) {
          if (innerEscaped) innerEscaped = false;
          else if (inner === "\\") innerEscaped = true;
          else if (inner === innerQuote) innerQuote = undefined;
        } else if (inner === '"' || inner === "'") {
          innerQuote = inner;
        } else if (inner === "]") {
          break;
        }
        i += 1;
      }
      if (i >= compound.length || compound[i] !== "]") return null;
      tokens.push({
        raw: compound.slice(start, i + 1),
        topLevel: parenDepth === 0,
      });
      i += 1;
      continue;
    }
    i += 1;
  }

  return parenDepth === 0 && !quote ? tokens : null;
}

function parseExactTargetNodeAttr(rawAttr: string, targetNodeId: string): {
  isNodeAttr: boolean;
  isExactTarget: boolean;
} {
  const inner = rawAttr.slice(1, -1).trim();
  const nameMatch = /^([a-zA-Z_-][a-zA-Z0-9_-]*)/.exec(inner);
  if (!nameMatch || !DATA_UIUX_NODE_ATTR_NAME.test(nameMatch[1]!)) {
    return { isNodeAttr: false, isExactTarget: false };
  }
  // Exact match: data-uiux-node="target" or data-uiux-node='target' with no i/s flags or substring operators
  const exactMatch =
    /^data-uiux-node\s*=\s*(?:"([^"]*)"|'([^']*)')$/i.exec(inner);
  if (!exactMatch) {
    return { isNodeAttr: true, isExactTarget: false };
  }
  const value = exactMatch[1] ?? exactMatch[2] ?? "";
  return { isNodeAttr: true, isExactTarget: value === targetNodeId };
}

function validateComplexSelector(
  selector: string,
  targetNodeId: string,
  violations: string[],
): void {
  if (!selector) {
    violations.push("Scoped nodeCss contains an empty selector.");
    return;
  }
  if (selector.includes("\\")) {
    violations.push(`Selector "${selector}" uses CSS escape sequences, which are forbidden in scoped nodeCss.`);
    return;
  }
  if (selector.includes("&")) {
    violations.push(`Selector "${selector}" uses CSS nesting (&), which is forbidden in scoped nodeCss.`);
    return;
  }
  if (FORBIDDEN_PSEUDO_PATTERN.test(selector)) {
    violations.push(`Selector "${selector}" uses a forbidden pseudo-selector that can escape node scope.`);
    return;
  }

  const parsed = parseComplexSelector(selector);
  if (!parsed || parsed.compounds.length === 0) {
    violations.push(`Selector "${selector}" could not be parsed cleanly.`);
    return;
  }

  const [rootCompound, ...descendantCompounds] = parsed.compounds;
  const rootAttrs = extractAttributeTokens(rootCompound!);
  if (!rootAttrs) {
    violations.push(`Root selector "${rootCompound}" has malformed brackets or parentheses.`);
    return;
  }

  let matchedExactTarget = false;
  for (const attr of rootAttrs) {
    const check = parseExactTargetNodeAttr(attr.raw, targetNodeId);
    if (!check.isNodeAttr) continue;
    if (!attr.topLevel || !check.isExactTarget) {
      violations.push(
        `Selector "${selector}" must anchor directly on [data-uiux-node="${targetNodeId}"] without wildcards, flags, or functional wrappers.`,
      );
      return;
    }
    matchedExactTarget = true;
  }

  if (!matchedExactTarget) {
    violations.push(
      `Selector "${selector}" must start with [data-uiux-node="${targetNodeId}"] as its root compound selector.`,
    );
    return;
  }

  const firstCombinator = parsed.combinators[0];
  if (firstCombinator === "+" || firstCombinator === "~") {
    violations.push(
      `Selector "${selector}" uses a sibling combinator (${firstCombinator}) directly off the target node, which escapes node scope.`,
    );
    return;
  }

  for (const descendant of descendantCompounds) {
    const attrs = extractAttributeTokens(descendant);
    if (!attrs) {
      violations.push(`Descendant selector "${descendant}" has malformed brackets or parentheses.`);
      return;
    }
    for (const attr of attrs) {
      const check = parseExactTargetNodeAttr(attr.raw, targetNodeId);
      if (check.isNodeAttr) {
        violations.push(
          `Selector "${selector}" references another data-uiux-node inside a descendant selector, which is forbidden.`,
        );
        return;
      }
    }
  }
}

function validateDeclarationBlock(blockBody: string, violations: string[]): void {
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let parenDepth = 0;

  for (let i = 0; i < blockBody.length; i += 1) {
    const ch = blockBody[i]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      continue;
    }
    if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) {
        violations.push("Scoped nodeCss contains unbalanced parentheses in a declaration block.");
        return;
      }
      continue;
    }
    if (ch === "{" || ch === "}") {
      violations.push(
        "CSS nesting blocks inside style declarations are forbidden in scoped nodeCss; write flat top-level selectors instead.",
      );
      return;
    }
  }

  if (quote || parenDepth !== 0) {
    violations.push("Scoped nodeCss contains malformed strings or parentheses in a declaration block.");
  }
}

function validateRuleStream(
  cssText: string,
  targetNodeId: string,
  violations: string[],
): number {
  let i = 0;
  let ruleCount = 0;

  const skipWhitespace = (): void => {
    while (i < cssText.length && /\s/.test(cssText[i]!)) {
      i += 1;
    }
  };

  const readBalancedBlock = (): string | null => {
    if (cssText[i] !== "{") return null;
    const start = i + 1;
    let depth = 1;
    let quote: '"' | "'" | undefined;
    let escaped = false;
    i += 1;

    while (i < cssText.length && depth > 0) {
      const ch = cssText[i]!;
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === quote) quote = undefined;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const inner = cssText.slice(start, i);
          i += 1;
          return inner;
        }
      }
      i += 1;
    }
    return null;
  };

  while (i < cssText.length) {
    skipWhitespace();
    if (i >= cssText.length) break;

    if (cssText[i] === "}") {
      violations.push("Scoped nodeCss contains an unexpected closing brace '}'.");
      return ruleCount;
    }

    const preludeStart = i;
    let quote: '"' | "'" | undefined;
    let escaped = false;
    let parenDepth = 0;
    let bracketDepth = 0;

    while (i < cssText.length) {
      const ch = cssText[i]!;
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === quote) quote = undefined;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === "(") {
        parenDepth += 1;
        i += 1;
        continue;
      }
      if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth < 0) {
          violations.push("Scoped nodeCss contains unbalanced parentheses.");
          return ruleCount;
        }
        i += 1;
        continue;
      }
      if (ch === "[") {
        bracketDepth += 1;
        i += 1;
        continue;
      }
      if (ch === "]") {
        bracketDepth -= 1;
        if (bracketDepth < 0) {
          violations.push("Scoped nodeCss contains unbalanced square brackets.");
          return ruleCount;
        }
        i += 1;
        continue;
      }
      if (parenDepth === 0 && bracketDepth === 0 && (ch === "{" || ch === ";" || ch === "}")) {
        break;
      }
      i += 1;
    }

    const prelude = cssText.slice(preludeStart, i).trim();
    const terminator = cssText[i];

    if (terminator === ";") {
      if (prelude.startsWith("@")) {
        const atName = /^@([a-zA-Z0-9_-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "unknown";
        violations.push(`At-rule "@${atName}" is forbidden in scoped nodeCss.`);
      } else if (prelude) {
        violations.push(`Unexpected bare CSS statement "${prelude.slice(0, 60)}" outside a rule block.`);
      }
      i += 1;
      continue;
    }

    if (terminator !== "{") {
      violations.push("Scoped nodeCss has an unclosed or malformed CSS rule.");
      return ruleCount;
    }

    const blockBody = readBalancedBlock();
    if (blockBody === null) {
      violations.push("Scoped nodeCss has unbalanced curly braces.");
      return ruleCount;
    }

    if (prelude.startsWith("@")) {
      const atName = /^@([a-zA-Z0-9_-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
      if (!ALLOWED_GROUP_AT_RULES.has(atName)) {
        violations.push(
          `At-rule "@${atName || "unknown"}" is forbidden in scoped nodeCss; only @media, @supports, and @container are permitted.`,
        );
        continue;
      }
      const nestedCount = validateRuleStream(blockBody, targetNodeId, violations);
      if (nestedCount === 0) {
        violations.push(`@${atName} block must contain at least one scoped style rule for "${targetNodeId}".`);
      }
      ruleCount += nestedCount;
      continue;
    }

    const selectors = splitTopLevelCommas(prelude);
    if (!selectors || selectors.length === 0) {
      violations.push(`Could not parse selector list "${prelude.slice(0, 80)}".`);
      continue;
    }
    for (const selector of selectors) {
      validateComplexSelector(selector, targetNodeId, violations);
    }
    validateDeclarationBlock(blockBody, violations);
    ruleCount += 1;
  }

  return ruleCount;
}

/**
 * Strictly verify that a node-level CSS snippet can ONLY style `targetNodeId`
 * and its descendants, without touching shared tokens, siblings, ancestors,
 * other nodes, or global CSS rules.
 */
export function validateScopedNodeCss(
  css: string,
  targetNodeId: string,
): ScopedCssValidationResult {
  const violations: string[] = [];
  if (!isValidNodeIdForMarker(targetNodeId)) {
    return {
      valid: false,
      violations: [`Invalid targetNodeId "${targetNodeId}" for scoped nodeCss.`],
    };
  }
  const trimmed = css.trim();
  if (!trimmed) {
    return { valid: false, violations: ["Scoped nodeCss must not be empty."] };
  }
  if (Buffer.byteLength(trimmed, "utf8") > MAX_SCOPED_CSS_BYTES) {
    violations.push(`Scoped nodeCss exceeds the ${MAX_SCOPED_CSS_BYTES}-byte limit.`);
  }
  if (HTML_BREAKOUT_PATTERN.test(trimmed)) {
    violations.push("Scoped nodeCss must not contain </style or <script tags.");
  }
  if (MARKER_SPOOF_PATTERN.test(trimmed)) {
    violations.push("Scoped nodeCss must not contain reserved uiux-node-css boundary markers.");
  }
  if (DANGEROUS_VALUE_PATTERN.test(trimmed)) {
    violations.push("Scoped nodeCss contains a disallowed executable CSS value (javascript:/expression/behavior).");
  }

  const lexed = stripCommentsAndValidateLexical(trimmed);
  if (!lexed.ok) {
    violations.push(lexed.violation);
    return { valid: false, violations };
  }

  const ruleCount = validateRuleStream(lexed.text, targetNodeId, violations);
  if (ruleCount === 0 && violations.length === 0) {
    violations.push("Scoped nodeCss must contain at least one CSS style rule targeting the node.");
  }

  return { valid: violations.length === 0, violations };
}

interface ParsedMarkerBlocks {
  ok: boolean;
  blocks: ScopedNodeCssBlock[];
  violations: string[];
}

function parseScopedBlocks(fullCss: string): ParsedMarkerBlocks {
  const blocks: ScopedNodeCssBlock[] = [];
  const violations: string[] = [];
  let openStart: { nodeId: string; index: number; bodyStart: number } | null = null;
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let i = 0;

  while (i < fullCss.length) {
    const ch = fullCss[i]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "/" && fullCss[i + 1] === "*") {
      const end = fullCss.indexOf("*/", i + 2);
      if (end < 0) break;
      const comment = fullCss.slice(i, end + 2);
      const startMatch = /^\/\*\s*uiux-node-css:start\s+([^\r\n*]+?)\s*\*\/$/.exec(comment);
      const endMatch = /^\/\*\s*uiux-node-css:end\s+([^\r\n*]+?)\s*\*\/$/.exec(comment);

      if (startMatch) {
        if (openStart) {
          violations.push(`Nested or unclosed uiux-node-css block for "${openStart.nodeId}".`);
          return { ok: false, blocks, violations };
        }
        openStart = {
          nodeId: startMatch[1]!.trim(),
          index: i,
          bodyStart: end + 2,
        };
      } else if (endMatch) {
        const endNodeId = endMatch[1]!.trim();
        if (!openStart || openStart.nodeId !== endNodeId) {
          violations.push(`Unmatched uiux-node-css:end marker for "${endNodeId}".`);
          return { ok: false, blocks, violations };
        }
        blocks.push({
          nodeId: openStart.nodeId,
          body: fullCss.slice(openStart.bodyStart, i).trim(),
          start: openStart.index,
          end: end + 2,
        });
        openStart = null;
      }

      i = end + 2;
      continue;
    }
    i += 1;
  }

  if (openStart) {
    violations.push(`Unclosed uiux-node-css:start marker for "${openStart.nodeId}".`);
    return { ok: false, blocks, violations };
  }

  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.nodeId)) {
      violations.push(`Duplicate uiux-node-css block found for "${block.nodeId}".`);
      return { ok: false, blocks, violations };
    }
    seen.add(block.nodeId);
  }

  return { ok: true, blocks, violations };
}

/**
 * Extract the existing scoped CSS block for `nodeId` from full synthesized CSS.
 */
export function extractScopedNodeCss(
  fullCss: string,
  nodeId: string,
): ExtractScopedNodeCssResult {
  const parsed = parseScopedBlocks(fullCss);
  if (!parsed.ok) return { found: false };
  const match = parsed.blocks.find((block) => block.nodeId === nodeId);
  if (!match) return { found: false };
  return {
    found: true,
    body: match.body,
    start: match.start,
    end: match.end,
  };
}

/**
 * Validate and atomically insert or replace the scoped CSS block for
 * `targetNodeId` while keeping shared CSS and all other node blocks verbatim.
 */
export function upsertScopedNodeCss(
  baseCss: string,
  targetNodeId: string,
  scopedCss: string,
): UpsertScopedNodeCssResult {
  const validation = validateScopedNodeCss(scopedCss, targetNodeId);
  if (!validation.valid) {
    return { ok: false, violations: validation.violations };
  }

  const parsed = parseScopedBlocks(baseCss);
  if (!parsed.ok) {
    return { ok: false, violations: parsed.violations };
  }

  const trimmedBody = scopedCss.trim();
  const formattedBlock = [
    formatStartMarker(targetNodeId),
    trimmedBody,
    formatEndMarker(targetNodeId),
  ].join("\n");

  const existing = parsed.blocks.find((block) => block.nodeId === targetNodeId);
  if (existing) {
    if (existing.body === trimmedBody) {
      return { ok: true, css: baseCss, changed: false };
    }
    const nextCss =
      baseCss.slice(0, existing.start) + formattedBlock + baseCss.slice(existing.end);
    return { ok: true, css: nextCss, changed: true };
  }

  const separator = baseCss.trim().length === 0 ? "" : "\n\n";
  const nextCss = `${baseCss.trimEnd()}${separator}${formattedBlock}`;
  return { ok: true, css: nextCss, changed: true };
}

/**
 * Independently verify that a CSS diff between `previousCss` and `candidateCss`
 * ONLY inserted or replaced the valid scoped block for `targetNodeId`, leaving
 * all shared CSS and every non-target scoped CSS block byte-for-byte intact.
 */
export function verifyScopedCssDiff(
  previousCss: string,
  candidateCss: string,
  targetNodeId: string,
): ScopedCssDiffResult {
  if (previousCss === candidateCss) {
    return { valid: true, changed: false, violations: [] };
  }

  const prevParsed = parseScopedBlocks(previousCss);
  const nextParsed = parseScopedBlocks(candidateCss);
  if (!prevParsed.ok || !nextParsed.ok) {
    return {
      valid: false,
      changed: true,
      violations: [...prevParsed.violations, ...nextParsed.violations],
    };
  }

  const prevTarget = prevParsed.blocks.find((block) => block.nodeId === targetNodeId);
  const nextTarget = nextParsed.blocks.find((block) => block.nodeId === targetNodeId);

  if (!nextTarget) {
    return {
      valid: false,
      changed: true,
      violations: [
        "The patch changed shared CSS outside a valid target-scoped nodeCss block.",
      ],
    };
  }

  const bodyCheck = validateScopedNodeCss(nextTarget.body, targetNodeId);
  if (!bodyCheck.valid) {
    return {
      valid: false,
      changed: true,
      violations: bodyCheck.violations,
    };
  }

  if (prevTarget) {
    const prefixMatches =
      previousCss.slice(0, prevTarget.start) === candidateCss.slice(0, nextTarget.start);
    const suffixMatches =
      previousCss.slice(prevTarget.end) === candidateCss.slice(nextTarget.end);
    if (!prefixMatches || !suffixMatches) {
      return {
        valid: false,
        changed: true,
        violations: [
          `The patch altered shared CSS or another node's scoped CSS outside "${targetNodeId}".`,
        ],
      };
    }
    return {
      valid: true,
      changed: prevTarget.body !== nextTarget.body,
      violations: [],
    };
  }

  const beforeBlock = candidateCss.slice(0, nextTarget.start);
  const afterBlock = candidateCss.slice(nextTarget.end);
  if (beforeBlock.trimEnd() !== previousCss.trimEnd() || afterBlock.trim().length > 0) {
    return {
      valid: false,
      changed: true,
      violations: [
        `The patch altered shared CSS outside the appended scoped block for "${targetNodeId}".`,
      ],
    };
  }

  return { valid: true, changed: true, violations: [] };
}
