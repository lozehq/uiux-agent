import ts from "typescript";
import { HOST_RUNTIME_MODULE } from "../host-bundle.js";
import type { HostNodeMount } from "./host-runtime.js";
import { extractRenderedHtml, extractStaticNodeFragments } from "./static-markup.js";

/**
 * Host mount slots: the one element that tells the mount runtime which mother
 * component to render where. The server generates every slot (component id,
 * runtime kind and sample props); page code only places it. Both synthesis
 * modes share this contract.
 */

/** The only import a host-stack app module may contain. */
export const HOST_RUNTIME_IMPORT = `import { mountHostNodes } from "${HOST_RUNTIME_MODULE}";`;
const MOUNT_FUNCTION = "mountHostNodes";
const MOUNT_ATTRIBUTE = "data-uiux-mount";
const MOUNT_DATASET_KEY = "uiuxMount";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * On a dark page the mount root carries `class="dark"` and `data-theme="dark"`,
 * the two switches component libraries read for their dark theme.
 */
export function buildHostSlotHtml(componentId: string, mount: HostNodeMount): string {
  const dark = mount.spec.scheme === "dark";
  return `<div class="uiux-host-root${dark ? " dark" : ""}"${dark ? ' data-theme="dark"' : ""} ${MOUNT_ATTRIBUTE}="${mount.kind}" data-component-id="${escapeHtml(componentId)}" data-uiux-props="${escapeHtml(JSON.stringify(mount.spec))}"></div>`;
}

export interface HostSlotSpec {
  nodeId: string;
  componentId: string;
  kind: HostNodeMount["kind"];
  slotHtml: string;
  /** The mount behind the slot, so Claude-written copy can rebuild it (see mount-copy.ts). */
  mount?: HostNodeMount;
}

export type HostSlotRule =
  | "disallowed-import"
  | "missing-runtime-import"
  | "missing-mount-call"
  | "missing-slot"
  | "slot-tampered"
  | "duplicate-slot"
  | "stray-mount";

export interface HostSlotIssue {
  ruleId: HostSlotRule;
  nodeId?: string;
  message: string;
}

const MESSAGES: Record<HostSlotRule, string> = {
  "disallowed-import": `appModuleTs may only import { ${MOUNT_FUNCTION} } from "${HOST_RUNTIME_MODULE}"; remove every other import, require or re-export.`,
  "missing-runtime-import": `appModuleTs must start with: ${HOST_RUNTIME_IMPORT}`,
  "missing-mount-call": `mountApp must call ${MOUNT_FUNCTION}(root) right after assigning innerHTML.`,
  "missing-slot": "This mounted node does not contain its slotHtml; place it verbatim inside the node root.",
  "slot-tampered": "This node has a mount slot, but it is not the exact slotHtml; copy it verbatim and do not edit its attributes or props.",
  "duplicate-slot": "This node's slotHtml appears more than once; keep exactly one.",
  "stray-mount": `${MOUNT_ATTRIBUTE} appears outside the server-issued slots; only the listed slots may carry it, and code must not create, select or set it.`,
};

function issue(ruleId: HostSlotRule, nodeId?: string): HostSlotIssue {
  return { ruleId, ...(nodeId ? { nodeId } : {}), message: MESSAGES[ruleId] };
}

function countOccurrences(text: string, needle: string): number {
  let count = 0;
  for (let index = text.indexOf(needle); index !== -1; index = text.indexOf(needle, index + needle.length)) count++;
  return count;
}

function isRuntimeImport(statement: ts.ImportDeclaration): boolean {
  const clause = statement.importClause;
  if (!ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== HOST_RUNTIME_MODULE) return false;
  if (!clause || clause.isTypeOnly || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
  const [only, ...rest] = clause.namedBindings.elements;
  return Boolean(only) && rest.length === 0 && !only!.propertyName && !only!.isTypeOnly && only!.name.text === MOUNT_FUNCTION;
}

/** Detect the validated runtime import independently of quote and whitespace formatting. */
export function hasHostRuntimeImport(appModuleTs: string): boolean {
  const source = ts.createSourceFile("app-module.ts", appModuleTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return source.statements.some((statement) => ts.isImportDeclaration(statement) && isRuntimeImport(statement));
}

/** Import rules: exactly the runtime import, no other module access, and a mount call. */
function scanModuleAccess(appModuleTs: string): HostSlotIssue[] {
  const source = ts.createSourceFile("app-module.ts", appModuleTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let runtimeImports = 0;
  let disallowed = false;
  let mountCall = false;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      if (isRuntimeImport(statement)) runtimeImports++;
      else disallowed = true;
    } else if (ts.isImportEqualsDeclaration(statement) || (ts.isExportDeclaration(statement) && statement.moduleSpecifier)) {
      disallowed = true;
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === "require") disallowed = true;
      if (node.expression.text === MOUNT_FUNCTION) mountCall = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const issues: HostSlotIssue[] = [];
  if (disallowed || runtimeImports > 1) issues.push(issue("disallowed-import"));
  if (runtimeImports === 0) issues.push(issue("missing-runtime-import"));
  if (!mountCall) issues.push(issue("missing-mount-call"));
  return issues;
}

/**
 * Slot placeholders (Step 14): Claude synthesis never copies slotHtml. The model
 * writes one short placeholder per mounted node and the server swaps in the
 * real slot before any check runs, so the slot cannot be mistyped and the
 * model's submission stays small.
 */
export const HOST_SLOT_TAG = "uiux-host-slot";

export function hostSlotPlaceholder(nodeId: string): string {
  return `<${HOST_SLOT_TAG} node="${escapeHtml(nodeId)}"></${HOST_SLOT_TAG}>`;
}

// Accepts the paired or self-closing form, either quote style, and quotes escaped inside a JS string.
const PLACEHOLDER_PATTERN = /<uiux-host-slot\s+node\s*=\s*(\\?["'])([^"'\\<>]*)\1\s*(?:\/\s*>|>\s*<\/uiux-host-slot\s*>)/gi;
const LEFTOVER_PATTERN = /<\/?uiux-host-slot\b/i;

function slotForNode(slots: HostSlotSpec[], raw: string): HostSlotSpec | undefined {
  return slots.find((slot) => slot.nodeId === raw || escapeHtml(slot.nodeId) === raw);
}

function escapeTemplateText(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");
}

/**
 * Swap placeholders for their slots; unknown ones are left as they are. `template`
 * means the text is raw template-literal source, so the slot is escaped for it.
 */
export function expandPlaceholdersInHtml(html: string, slots: HostSlotSpec[], context: "html" | "template" = "html"): string {
  return html.replace(PLACEHOLDER_PATTERN, (match, _quote: string, raw: string) => {
    const slot = slotForNode(slots, raw);
    if (!slot) return match;
    return context === "template" ? escapeTemplateText(slot.slotHtml) : slot.slotHtml;
  });
}

/**
 * Swap placeholders inside the string and template literals of an app module.
 * String literals are re-serialized, so the inserted quotes never break them.
 */
export function expandHostSlotPlaceholders(appModuleTs: string, slots: HostSlotSpec[]): string {
  if (!LEFTOVER_PATTERN.test(appModuleTs)) return appModuleTs;
  const source = ts.createSourceFile("app-module.ts", appModuleTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const visit = (node: ts.Node): void => {
    const start = node.getStart(source);
    const raw = appModuleTs.slice(start, node.end);
    if (ts.isStringLiteral(node) && LEFTOVER_PATTERN.test(node.text)) {
      const value = expandPlaceholdersInHtml(node.text, slots);
      if (value !== node.text) edits.push({ start, end: node.end, text: JSON.stringify(value) });
      return;
    }
    if (
      (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) &&
      LEFTOVER_PATTERN.test(raw)
    ) {
      const value = expandPlaceholdersInHtml(raw, slots, "template");
      if (value !== raw) edits.push({ start, end: node.end, text: value });
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  let result = appModuleTs;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = `${result.slice(0, edit.start)}${edit.text}${result.slice(edit.end)}`;
  }
  return result;
}

/** Replace each issued slot in rendered markup with its placeholder (what the model sees in a patch). */
export function collapseHostSlots(html: string, slots: HostSlotSpec[]): string {
  return slots.reduce((text, slot) => text.replaceAll(slot.slotHtml, hostSlotPlaceholder(slot.nodeId)), html);
}

/** A rendered mount element; its props are HTML-escaped, so no raw `>` can occur inside the tag. */
const MOUNT_ELEMENT_PATTERN = /<div\b[^>]*\bdata-uiux-mount\s*=[^>]*>\s*<\/div\s*>/gi;

/**
 * Show one mounted node's previous markup to the model with its placeholder.
 * A patch issues the node a fresh slot (its props follow the new copy), so the
 * old mount element no longer equals any issued slot; every mount element in
 * the node's own markup belongs to that node.
 */
export function collapseNodeMounts(nodeHtml: string, nodeId: string): string {
  return nodeHtml.replace(MOUNT_ELEMENT_PATTERN, hostSlotPlaceholder(nodeId));
}

/** True when a placeholder is still present after expansion (an unknown node or a malformed tag). */
export function hasLeftoverPlaceholder(text: string): boolean {
  return LEFTOVER_PATTERN.test(text);
}

/**
 * Check that a host-stack app module places every server-issued slot verbatim,
 * once, inside its own node, carries no other mount markers, and imports only
 * the mount runtime. `slots` lists every mounted node of the page; `nodeIds`
 * narrows the per-node checks (a session patch only checks its target).
 */
export function validateHostSlots(appModuleTs: string, slots: HostSlotSpec[], nodeIds?: string[]): HostSlotIssue[] {
  const issues = scanModuleAccess(appModuleTs);
  const fragments = extractStaticNodeFragments(appModuleTs);
  const checked = nodeIds ? slots.filter((slot) => nodeIds.includes(slot.nodeId)) : slots;
  for (const slot of checked) {
    const fragment = fragments.get(slot.nodeId)?.[0] ?? "";
    const exact = countOccurrences(fragment, slot.slotHtml);
    if (exact > 1) issues.push(issue("duplicate-slot", slot.nodeId));
    else if (exact === 0) issues.push(issue(fragment.includes(MOUNT_ATTRIBUTE) ? "slot-tampered" : "missing-slot", slot.nodeId));
  }
  const rendered = extractRenderedHtml(appModuleTs).join("\n");
  const placed = slots.reduce((sum, slot) => sum + countOccurrences(rendered, slot.slotHtml), 0);
  const markers = countOccurrences(rendered, MOUNT_ATTRIBUTE);
  // A marker that only code (not static markup) can produce, e.g. setAttribute or dataset.
  const codeMarkers = countOccurrences(appModuleTs, MOUNT_ATTRIBUTE) > markers || appModuleTs.includes(MOUNT_DATASET_KEY);
  if (markers > placed || placed > slots.length || codeMarkers) issues.push(issue("stray-mount"));
  return issues;
}
