import type { DesignTokenSystem } from "@uiux-agent/schema";
import { DANGEROUS_VALUE_PATTERN } from "../plane-b/scoped-css.js";
import { g2Finding, scanLeakText, type G2Finding } from "./g2-script-rules.js";

/**
 * GATE G2 for generated CSS: injection rules (shared with the scoped node CSS
 * validator) and design-token references. Comments are stripped before the
 * injection and token rules run; the leak rules still see them.
 */

const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;
const CSS_IMPORT = /@import\b/i;
const CUSTOM_PROPERTY_DEFINITION = /(--[A-Za-z0-9_-]+)\s*:/g;
const VAR_REFERENCE = /var\(\s*(--[A-Za-z0-9_-]+)\s*([,)])/g;
/** `--name` written inside a JS string, e.g. style.setProperty("--mx", ...). */
const SCRIPT_CUSTOM_PROPERTY = /["'`;\s{](--[A-Za-z0-9_-]+)\s*["'`:]/g;

export function stripCssComments(css: string): string {
  return css.replace(CSS_COMMENT, " ");
}

function collect(pattern: RegExp, text: string, into: Set<string>): void {
  for (const match of text.matchAll(pattern)) into.add(match[1]!);
}

/** Custom properties the namespace token system defines. */
export function tokenCustomProperties(tokens: DesignTokenSystem | null): Set<string> {
  const names = new Set<string>();
  if (!tokens) return names;
  for (const key of Object.keys(tokens.cssRootVariables)) names.add(key.startsWith("--") ? key : `--${key}`);
  for (const domain of Object.values(tokens.domains)) {
    for (const entry of Object.values(domain ?? {})) if (entry.cssVar) names.add(entry.cssVar);
  }
  return names;
}

export interface CssScanInput {
  field: string;
  css: string;
  tokens: DesignTokenSystem | null;
  /** Other CSS on the page (sandbox reset, component styles) whose definitions count. */
  extraCss?: string[];
  /** Generated scripts, which may set custom properties at runtime. */
  scripts?: string[];
  privatePaths?: string[];
}

export function scanGeneratedCss(input: CssScanInput): G2Finding[] {
  const findings: G2Finding[] = [];
  const css = stripCssComments(input.css);
  if (CSS_IMPORT.test(css)) findings.push(g2Finding("css-import", input.field));
  if (DANGEROUS_VALUE_PATTERN.test(css)) findings.push(g2Finding("css-dangerous-value", input.field));

  const defined = tokenCustomProperties(input.tokens);
  for (const text of [css, ...(input.extraCss ?? []).map(stripCssComments)]) collect(CUSTOM_PROPERTY_DEFINITION, text, defined);
  for (const script of input.scripts ?? []) collect(SCRIPT_CUSTOM_PROPERTY, script, defined);
  for (const match of css.matchAll(VAR_REFERENCE)) {
    if (match[2] === ")" && !defined.has(match[1]!)) {
      findings.push(g2Finding("undefined-token", input.field));
      break;
    }
  }

  findings.push(...scanLeakText(input.field, input.css, input.privatePaths));
  return findings;
}
