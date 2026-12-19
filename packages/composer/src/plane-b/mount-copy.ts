import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { GenerationTraceRecorder } from "../trace/recorder.js";
import type { HostNodeMount } from "./host-runtime.js";
import { buildHostSlotHtml, type HostSlotSpec } from "./host-slots.js";
import { findVaultMarkers } from "./leak-gate.js";
import { extractStaticNodeFragments } from "./static-markup.js";

/**
 * Claude-written copy for mounted mother components (spec 16). The server
 * owns the shape of a mount's props: which content props it has, their types
 * and the list item fields, plus every callback, controlled state, variant and
 * link. The model may only replace the content values inside that shape, and
 * the server rebuilds the slot from them. The component itself is unchanged.
 */
export const SYNTH_WRITE_MOUNT_COPY_TOOL = "vault_write_mount_copy";

const MAX_STRING = 240;
const MAX_ITEMS = 12;
/** Props the server keeps: the blueprint's variant choice and anything that is a link or an asset. */
const SERVER_KEY = /^variant$/;
const LINK_KEY = /url|href|src|image|img|icon|avatar|logo|photo|video|poster/i;

export interface MountCopyIssue {
  path: string;
  message: string;
}

/**
 * The content the model may rewrite: a React or Vue mount's props without
 * server-owned ones, or the text slots the server fills in an HTML mount.
 */
export function mountContent(mount: HostNodeMount): Record<string, unknown> {
  if (mount.kind === "html") return { ...(mount.spec.slots ?? {}) };
  const content: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mount.spec.props)) {
    if (!SERVER_KEY.test(key)) content[key] = value;
  }
  return content;
}

function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** One template per list: keys every item has are required, keys some item has are allowed. */
function itemTemplate(items: unknown[]): { sample: unknown; required: Set<string>; allowed: Map<string, unknown> } | undefined {
  if (items.length === 0) return undefined;
  const objects = items.filter((item): item is Record<string, unknown> => kindOf(item) === "object");
  if (objects.length !== items.length) return { sample: items[0], required: new Set(), allowed: new Map() };
  const allowed = new Map<string, unknown>();
  for (const item of objects) for (const [key, value] of Object.entries(item)) if (!allowed.has(key)) allowed.set(key, value);
  // Links and assets may be left out: the server never asks the model for them.
  const required = new Set([...allowed.keys()].filter((key) => !LINK_KEY.test(key) && objects.every((item) => key in item)));
  return { sample: items[0], required, allowed };
}

function checkValue(
  base: unknown,
  value: unknown,
  path: string,
  key: string,
  issues: MountCopyIssue[],
  privatePaths: string[],
): void {
  const want = kindOf(base);
  const got = kindOf(value);
  if (want !== got) {
    issues.push({ path, message: `Expected a ${want}, got a ${got}.` });
    return;
  }
  if (got === "string") {
    const text = value as string;
    if (LINK_KEY.test(key) && text !== base) issues.push({ path, message: "Links and assets stay as the server set them; leave this field unchanged." });
    else if (text.length > MAX_STRING) issues.push({ path, message: `Keep text to ${MAX_STRING} characters.` });
    else if (findVaultMarkers(text).length > 0 || privatePaths.some((p) => text.includes(p))) {
      issues.push({ path, message: "Write visible copy in your own words, with no vault markers or file paths." });
    }
    return;
  }
  if (got === "number" && !Number.isFinite(value as number)) {
    issues.push({ path, message: "Expected a finite number." });
    return;
  }
  if (got === "array") {
    const items = value as unknown[];
    const template = itemTemplate(base as unknown[]);
    if (!template) {
      if (items.length > 0) issues.push({ path, message: "This list stays empty." });
      return;
    }
    if (items.length < 1 || items.length > MAX_ITEMS) issues.push({ path, message: `Give 1 to ${MAX_ITEMS} items.` });
    items.slice(0, MAX_ITEMS).forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      if (template.allowed.size === 0) {
        checkValue(template.sample, item, itemPath, key, issues, privatePaths);
        return;
      }
      checkObject(template.allowed, template.required, item, itemPath, issues, privatePaths);
    });
    return;
  }
  if (got === "object") {
    const fields = new Map(Object.entries(base as Record<string, unknown>));
    checkObject(fields, new Set(fields.keys()), value, path, issues, privatePaths);
  }
}

function checkObject(
  allowed: Map<string, unknown>,
  required: Set<string>,
  value: unknown,
  path: string,
  issues: MountCopyIssue[],
  privatePaths: string[],
): void {
  if (kindOf(value) !== "object") {
    issues.push({ path, message: "Expected an object." });
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of required) if (!(key in record)) issues.push({ path: `${path}.${key}`, message: "This field is required." });
  for (const [key, field] of Object.entries(record)) {
    if (!allowed.has(key)) {
      issues.push({ path: `${path}.${key}`, message: `Unknown field; use only ${[...allowed.keys()].join(", ")}.` });
      continue;
    }
    checkValue(allowed.get(key), field, `${path}.${key}`, key, issues, privatePaths);
  }
}

function stripValue(base: unknown, value: unknown, path: string, dropped: string[]): unknown {
  if (kindOf(base) === "array" && Array.isArray(value)) {
    const template = itemTemplate(base as unknown[]);
    if (!template) {
      if (value.length > 0) dropped.push(path);
      return [];
    }
    if (template.allowed.size === 0) return value;
    return value.map((item, index) => stripFields(template.allowed, item, `${path}[${index}]`, dropped));
  }
  if (kindOf(base) === "object") return stripFields(new Map(Object.entries(base as Record<string, unknown>)), value, path, dropped);
  return value;
}

function stripFields(allowed: Map<string, unknown>, value: unknown, path: string, dropped: string[]): unknown {
  if (kindOf(value) !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, field]) =>
    [key, allowed.has(key) ? stripValue(allowed.get(key), field, `${path}.${key}`, dropped) : field]));
}

/**
 * Lists the server keeps empty (the mount's own value is `[]`, so there is no
 * item shape to check against) are emptied rather than rejected: the model
 * often fills them, and a rejection would cost it a whole turn for nothing.
 * Returns the props to use and the paths that were emptied.
 */
export function stripFixedEmptyLists(mount: HostNodeMount, props: Record<string, unknown>): { props: Record<string, unknown>; emptied: string[] } {
  const base = mountContent(mount);
  const emptied: string[] = [];
  const cleaned = Object.fromEntries(Object.entries(props).map(([key, value]) =>
    [key, key in base ? stripValue(base[key], value, key, emptied) : value]));
  return { props: cleaned, emptied };
}

/** Check model-written content against the mount's own shape. Keys left out keep the server's value. */
export function validateMountCopy(mount: HostNodeMount, props: Record<string, unknown>, privatePaths: string[] = []): MountCopyIssue[] {
  const base = mountContent(mount);
  const issues: MountCopyIssue[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (!(key in base)) {
      issues.push({
        path: key,
        message: Object.keys(base).length > 0
          ? `Not a content prop of this mount; use only ${Object.keys(base).join(", ")}.`
          : "This mount has no content props to write; it renders with its own defaults.",
      });
      continue;
    }
    checkValue(base[key], value, key, key, issues, privatePaths);
  }
  return issues;
}

/** The mount with the model's content merged over the server's props. */
export function withMountCopy(mount: HostNodeMount, props: Record<string, unknown>): HostNodeMount {
  if (mount.kind === "html") {
    return { ...mount, spec: { ...mount.spec, slots: { ...(mount.spec.slots ?? {}), ...(props as Record<string, string>) } } };
  }
  return { ...mount, spec: { ...mount.spec, props: { ...mount.spec.props, ...props } } };
}

/** Rebuild a slot from new content; the slot object is shared with the submit pipeline. */
export function applyMountCopy(slot: HostSlotSpec, props: Record<string, unknown>): void {
  if (!slot.mount) return;
  const mount = withMountCopy(slot.mount, props);
  slot.mount = mount;
  slot.slotHtml = buildHostSlotHtml(slot.componentId, mount);
}

const MOUNT_ELEMENT = /<div\b[^>]*\bdata-uiux-mount\s*=[^>]*>\s*<\/div\s*>/gi;

function unescapeAttribute(value: string): string {
  return value.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}

/**
 * A session patch keeps the copy the model wrote earlier: each slot takes the
 * props of the mount element its node rendered in the previous revision, when
 * they still fit the mount's shape. Without this, every non-target node would
 * carry a mount that no longer matches its fresh slot.
 */
export function adoptPreviousMountCopy(slots: HostSlotSpec[], previousAppModuleTs: string, privatePaths: string[] = []): number {
  const fragments = extractStaticNodeFragments(previousAppModuleTs);
  let adopted = 0;
  for (const slot of slots) {
    if (!slot.mount) continue;
    const fragment = fragments.get(slot.nodeId)?.[0] ?? "";
    for (const element of fragment.match(MOUNT_ELEMENT) ?? []) {
      if (!element.includes(`data-component-id="${slot.componentId}"`)) continue;
      const raw = /data-uiux-props="([^"]*)"/.exec(element)?.[1];
      if (raw === undefined) continue;
      try {
        const spec = JSON.parse(unescapeAttribute(raw)) as { props?: Record<string, unknown>; slots?: Record<string, unknown> };
        const previous = slot.mount.kind === "html" ? spec.slots : spec.props;
        const content = Object.fromEntries(Object.entries(previous ?? {}).filter(([key]) => key in mountContent(slot.mount!)));
        if (validateMountCopy(slot.mount, content, privatePaths).length > 0) continue;
        const before = slot.slotHtml;
        applyMountCopy(slot, content);
        if (slot.slotHtml !== before) adopted += 1;
      } catch {
        // Unreadable props: the node gets a fresh slot.
      }
      break;
    }
  }
  return adopted;
}

export interface MountCopyToolInput {
  slots: HostSlotSpec[];
  /** A session patch may only rewrite its target node. */
  targetNodeId?: string;
  privatePaths?: string[];
  trace?: GenerationTraceRecorder;
}

export function mountCopyTool(input: MountCopyToolInput) {
  return betaZodTool({
    name: SYNTH_WRITE_MOUNT_COPY_TOOL,
    description:
      "Optional: write the visible copy of one natively mounted component, using the content shape its hostMounts entry shows. The server checks the shape, then rebuilds that node's mount. Call it before the final submit, once per node; calling it again replaces that node's copy.",
    inputSchema: z.object({
      nodeId: z.string().describe("A nodeId from hostMounts."),
      props: z.record(z.string(), z.unknown()).describe("Content props with the same keys, types and item fields as the entry's content. Keys left out keep their current value."),
    }),
    eager_input_streaming: true,
    run: async ({ nodeId, props }) => {
      const slot = input.slots.find((candidate) => candidate.nodeId === nodeId);
      const reject = (issues: MountCopyIssue[]) => {
        input.trace?.step("synthesis", SYNTH_WRITE_MOUNT_COPY_TOOL, "mount_copy_error", `Mount copy for ${nodeId} was rejected (${issues.length} issue(s)).`, {
          violations: issues.map((issue) => `${issue.path}: ${issue.message}`),
        });
        return JSON.stringify({ status: "mount_copy_error", nodeId, issues });
      };
      if (!slot?.mount || (input.targetNodeId && nodeId !== input.targetNodeId)) {
        return reject([{ path: "nodeId", message: input.targetNodeId ? `Only the target node ${input.targetNodeId} can be changed.` : "Not a nodeId from hostMounts." }]);
      }
      const { props: cleaned, emptied } = stripFixedEmptyLists(slot.mount, props);
      const issues = validateMountCopy(slot.mount, cleaned, input.privatePaths);
      if (issues.length > 0) return reject(issues);
      applyMountCopy(slot, cleaned);
      input.trace?.step(
        "synthesis",
        SYNTH_WRITE_MOUNT_COPY_TOOL,
        "ok",
        `Model wrote the copy of mounted node ${nodeId} (${Object.keys(cleaned).length} prop(s)); the component itself is unchanged.${emptied.length > 0 ? ` ${emptied.length} list(s) the server keeps empty were emptied.` : ""}`,
      );
      return JSON.stringify({
        status: "saved",
        nodeId,
        props: Object.keys(cleaned),
        ...(emptied.length > 0 ? { keptEmpty: emptied, note: "These lists stay empty; the rest of the copy was saved." } : {}),
      });
    },
  });
}
