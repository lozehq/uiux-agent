import { parse } from "vue/compiler-sfc";
import type { HostMountSpec, HostPreparedComponent } from "../plane-b/host-runtime.js";
import type { HostMountKind } from "../plane-b/host-mount-source.js";
import { extractRenderedHtml } from "../plane-b/static-markup.js";
import { exportCompileError } from "./export-types.js";

/**
 * The page part of a Level-2 host export starts from the exact preview page:
 * the one static innerHTML string of the final app module, parsed into an
 * element tree with the Vue template parser (no new dependency). Mount slots
 * become mount nodes; HTML mother components are inlined with their slot copy.
 */
export interface PageAttr {
  name: string;
  /** Undefined for a bare boolean attribute. */
  value: string | undefined;
}

export interface PageElement {
  type: "element";
  tag: string;
  attrs: PageAttr[];
  children: PageNode[];
}

export interface PageText {
  type: "text";
  text: string;
}

export interface PageMountNode {
  type: "mount";
  mount: PageMount;
}

export type PageNode = PageElement | PageText | PageMountNode;

export interface PageMount {
  /** Order of the mount in the page, used for generated names. */
  index: number;
  componentId: string;
  kind: HostMountKind;
  spec: HostMountSpec;
}

export interface PageTree {
  nodes: PageNode[];
  mounts: PageMount[];
  /** Every `data-uiux-node` anchor, in page order. */
  anchors: string[];
  /** Every component placed in the page (mounted or inlined), first use first. */
  componentIds: string[];
}

export const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);

// Local structural view of the Vue template AST (compiler-core is not a direct dependency).
interface VueAstNode {
  type: number;
  tag?: string;
  props?: Array<{ type: number; name: string; value?: { content: string } }>;
  children?: VueAstNode[];
  content?: unknown;
  loc: { source: string };
}

const ELEMENT = 1;
const TEXT = 2;
const COMMENT = 3;
const INTERPOLATION = 5;
const ATTRIBUTE = 6;

/** Parse an HTML fragment into page nodes; fail closed on anything that is not plain HTML. */
export function parseHtmlFragment(html: string): PageNode[] {
  if (/<\/?template\b/i.test(html)) throw exportCompileError("The page markup contains a template element, which the export cannot convert.");
  const { descriptor, errors } = parse(`<template>${html}</template>`, { filename: "page.vue" });
  const ast = descriptor.template?.ast as { children?: VueAstNode[] } | undefined;
  if (errors.length > 0 || !ast) throw exportCompileError("The page markup could not be parsed for export.");
  const convert = (node: VueAstNode): PageNode[] => {
    switch (node.type) {
      case ELEMENT: {
        const attrs: PageAttr[] = [];
        for (const prop of node.props ?? []) {
          if (prop.type !== ATTRIBUTE) throw exportCompileError("The page markup has an attribute the export cannot convert.");
          attrs.push({ name: prop.name, value: prop.value?.content });
        }
        return [{ type: "element", tag: node.tag ?? "div", attrs, children: (node.children ?? []).flatMap(convert) }];
      }
      case TEXT:
        return [{ type: "text", text: String(node.content ?? "") }];
      case INTERPOLATION:
        // Plain HTML text that happens to contain `{{ }}`.
        return [{ type: "text", text: node.loc.source }];
      case COMMENT:
        return [];
      default:
        throw exportCompileError("The page markup has content the export cannot convert.");
    }
  };
  return (ast.children ?? []).flatMap(convert);
}

export function attrValue(element: PageElement, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

/** HTML mother component: fill `data-slot` copy exactly as the preview runtime does. */
function fillSlots(nodes: PageNode[], slots: Record<string, string>): PageNode[] {
  return nodes.map((node) => {
    if (node.type !== "element") return node;
    const slot = attrValue(node, "data-slot");
    if (slot !== undefined && Object.hasOwn(slots, slot)) {
      return { ...node, children: [{ type: "text", text: String(slots[slot]) }] };
    }
    return { ...node, children: fillSlots(node.children, slots) };
  });
}

function parseSpec(raw: string | undefined): HostMountSpec {
  try {
    const spec = JSON.parse(raw ?? "{}") as HostMountSpec;
    return {
      props: spec.props && typeof spec.props === "object" ? spec.props : {},
      callbacks: Array.isArray(spec.callbacks) ? spec.callbacks.filter((name) => typeof name === "string") : [],
      controlled: Array.isArray(spec.controlled) ? spec.controlled : [],
      ...(typeof spec.label === "string" ? { label: spec.label } : {}),
      ...(spec.slots && typeof spec.slots === "object" ? { slots: spec.slots } : {}),
      ...(spec.scheme === "dark" || spec.scheme === "light" ? { scheme: spec.scheme } : {}),
    };
  } catch {
    throw exportCompileError("A mount slot in the page carries props that are not valid JSON.");
  }
}

export function buildPageTree(appModuleTs: string, components: Map<string, HostPreparedComponent>): PageTree {
  const rendered = extractRenderedHtml(appModuleTs);
  if (rendered.length !== 1) throw exportCompileError("The page must render exactly one static markup string to be exported.");
  const mounts: PageMount[] = [];
  const anchors: string[] = [];
  const used = new Set<string>();
  const walk = (nodes: PageNode[]): PageNode[] => nodes.map((node): PageNode => {
    if (node.type !== "element") return node;
    const anchor = attrValue(node, "data-uiux-node");
    if (anchor !== undefined) anchors.push(anchor);
    const kind = attrValue(node, "data-uiux-mount");
    if (kind === undefined) return { ...node, children: walk(node.children) };
    const componentId = attrValue(node, "data-component-id") ?? "";
    const component = components.get(componentId);
    if (!component || component.kind !== kind) {
      throw exportCompileError("A mount slot in the page names a component that was not prepared for export.", componentId || undefined);
    }
    const spec = parseSpec(attrValue(node, "data-uiux-props"));
    used.add(componentId);
    if (kind === "html") {
      const inner = fillSlots(parseHtmlFragment(component.html ?? ""), spec.slots ?? {});
      const dark = spec.scheme === "dark";
      const attrs = [
        { name: "class", value: dark ? "uiux-host-root dark" : "uiux-host-root" },
        ...(dark ? [{ name: "data-theme", value: "dark" }] : []),
        { name: "data-component-id", value: componentId },
      ];
      return { type: "element", tag: "div", attrs, children: inner };
    }
    const mount: PageMount = { index: mounts.length, componentId, kind: kind as HostMountKind, spec };
    mounts.push(mount);
    return { type: "mount", mount };
  });
  const nodes = walk(parseHtmlFragment(rendered[0]!));
  return { nodes, mounts, anchors, componentIds: [...used] };
}

const escapeText = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

export interface SerializeOptions {
  /** Vue templates: keep `{{` literal. */
  vue?: boolean;
  renderMount?: (mount: PageMount) => string;
}

/** Serialize page nodes back to HTML (HTML pages and Vue templates). */
export function serializeHtml(nodes: PageNode[], options: SerializeOptions = {}): string {
  const text = (value: string): string => {
    const escaped = escapeText(value);
    return options.vue ? escaped.replaceAll("{{", "{{ '{{' }}") : escaped;
  };
  return nodes.map((node) => {
    if (node.type === "text") return text(node.text);
    if (node.type === "mount") {
      if (!options.renderMount) throw exportCompileError("A mounted component cannot be placed in this page type.", node.mount.componentId);
      return options.renderMount(node.mount);
    }
    if (/^on/i.test(node.tag) || node.attrs.some((attr) => /^on/i.test(attr.name))) {
      throw exportCompileError("The page markup has an inline event handler, which the export does not carry.");
    }
    if (node.tag.toLowerCase() === "script") throw exportCompileError("The page markup contains a script element.");
    if (options.vue && node.attrs.some((attr) => /^(v-|:|@|#)/.test(attr.name))) {
      throw exportCompileError("The page markup has an attribute Vue would read as a directive.");
    }
    const attrs = node.attrs.map((attr) => (attr.value === undefined ? ` ${attr.name}` : ` ${attr.name}="${escapeAttr(attr.value)}"`)).join("");
    if (VOID_ELEMENTS.has(node.tag.toLowerCase())) return `<${node.tag}${attrs}>`;
    const isStyle = node.tag.toLowerCase() === "style";
    if (isStyle && options.vue) throw exportCompileError("The page markup contains a style element, which a Vue template cannot hold.");
    const inner = isStyle
      ? node.children.map((child) => (child.type === "text" ? child.text.replace(/<\/style/gi, "<\\/style") : "")).join("")
      : serializeHtml(node.children, options);
    return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
  }).join("");
}
