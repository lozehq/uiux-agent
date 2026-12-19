import type { HostPreparedComponent } from "../plane-b/host-runtime.js";
import { sidebarFrameSource } from "../plane-b/host-mount-source.js";
import type { LaidOutComponent } from "./export-layout.js";
import { pageImport } from "./export-layout.js";
import { EXPORT_WATERMARK_TOKEN, exportCompileError } from "./export-types.js";
import { VOID_ELEMENTS, type PageElement, type PageMount, type PageNode, type PageTree } from "./page-tree.js";

/**
 * React host page: the preview markup as JSX, each mount slot replaced by a
 * small wrapper that renders the mother component with the same props,
 * controlled state, open trigger and `uiux:action` callbacks as the preview
 * mount runtime.
 */
export interface PageImports {
  pagePath: string;
  behaviorsImport: string;
  stylesheets: string[];
}

const ATTRIBUTE_NAMES: Record<string, string> = {
  class: "className", for: "htmlFor", tabindex: "tabIndex", readonly: "readOnly", maxlength: "maxLength", minlength: "minLength",
  colspan: "colSpan", rowspan: "rowSpan", autocomplete: "autoComplete", autofocus: "autoFocus", contenteditable: "contentEditable",
  crossorigin: "crossOrigin", srcset: "srcSet", enterkeyhint: "enterKeyHint", inputmode: "inputMode", spellcheck: "spellCheck",
  novalidate: "noValidate", formaction: "formAction", accesskey: "accessKey", datetime: "dateTime", usemap: "useMap",
  allowfullscreen: "allowFullScreen", referrerpolicy: "referrerPolicy", playsinline: "playsInline", "xlink:href": "xlinkHref",
  autoplay: "autoPlay", formnovalidate: "formNoValidate", ismap: "isMap", itemscope: "itemScope", nomodule: "noModule",
  disablepictureinpicture: "disablePictureInPicture", disableremoteplayback: "disableRemotePlayback",
  "xml:lang": "xmlLang", "xml:space": "xmlSpace", "accept-charset": "acceptCharset", "http-equiv": "httpEquiv",
};

const BOOLEAN_ATTRIBUTES = new Set([
  "allowfullscreen", "async", "autofocus", "autoplay", "checked", "controls", "default", "defer", "disabled",
  "disablepictureinpicture", "disableremoteplayback", "formnovalidate", "hidden", "inert", "ismap", "itemscope",
  "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected",
]);

const camel = (value: string): string => value.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
const js = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

function attributeName(element: PageElement, name: string): string {
  const lower = name.toLowerCase();
  const tag = element.tag.toLowerCase();
  if (lower.startsWith("on")) throw exportCompileError("The page markup has an inline event handler, which the export does not carry.");
  if (lower === "value" && ["input", "textarea", "select"].includes(tag)) return "defaultValue";
  if (lower === "checked" && tag === "input") return "defaultChecked";
  if (ATTRIBUTE_NAMES[lower]) return ATTRIBUTE_NAMES[lower]!;
  if (lower.startsWith("data-") || lower.startsWith("aria-")) return lower;
  if (!/^[A-Za-z][A-Za-z0-9:_-]*$/.test(name)) throw exportCompileError("The page markup has an attribute name the export cannot convert.");
  return name.includes("-") ? camel(name) : name;
}

/** `color: red; --mx: 0` -> `{ color: "red", "--mx": "0" }`. */
export function parseInlineStyle(style: string): Record<string, string> {
  const result: Record<string, string> = {};
  let depth = 0;
  let quote = "";
  let current = "";
  const declarations: string[] = [];
  for (const char of style) {
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === ";" && depth === 0) {
      declarations.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  declarations.push(current);
  for (const declaration of declarations) {
    const colon = declaration.indexOf(":");
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim();
    const value = declaration.slice(colon + 1).trim();
    if (!property || !value) continue;
    if (property.startsWith("--")) result[property] = value;
    else result[property.toLowerCase().replace(/^-ms-/, "ms-").replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase()).replace(/^webkit/, "Webkit").replace(/^moz/, "Moz")] = value;
  }
  return result;
}

function jsxAttributes(element: PageElement): string {
  return element.attrs.map((attr) => {
    const name = attributeName(element, attr.name);
    if (BOOLEAN_ATTRIBUTES.has(attr.name.toLowerCase())) return ` ${name}`;
    if (attr.value === undefined) return ` ${name}={""}`;
    if (name === "style") return ` style={${js(parseInlineStyle(attr.value))} as CSSProperties}`;
    return ` ${name}={${js(attr.value)}}`;
  }).join("");
}

function jsxNodes(nodes: PageNode[]): string {
  return nodes.map((node) => {
    if (node.type === "text") return node.text ? `{${js(node.text)}}` : "";
    if (node.type === "mount") return `<UiuxMount${node.mount.index} />`;
    const tag = node.tag;
    if (tag.toLowerCase() === "script") throw exportCompileError("The page markup contains a script element.");
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(tag)) throw exportCompileError("The page markup has an element name the export cannot convert.");
    const attrs = jsxAttributes(node);
    if (tag.toLowerCase() === "textarea") {
      const text = node.children.map((child) => (child.type === "text" ? child.text : "")).join("");
      return `<textarea${attrs}${text ? ` defaultValue={${js(text)}}` : ""} />`;
    }
    if (VOID_ELEMENTS.has(tag.toLowerCase()) || node.children.length === 0) return `<${tag}${attrs} />`;
    return `<${tag}${attrs}>${jsxNodes(node.children)}</${tag}>`;
  }).join("");
}

function importName(component: HostPreparedComponent, index: number): string {
  const local = `UiuxC${index}`;
  if (component.kind === "vue") return local;
  if (component.exports.includes(component.name)) return `{ ${component.name} as ${local} }`;
  if (component.exports.includes("default")) return local;
  const named = component.exports.find((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name));
  return named ? `{ ${named} as ${local} }` : local;
}

function mountWrapper(mount: PageMount): string {
  const { spec } = mount;
  const component = `UiuxC${mount.index}`;
  const controlled = spec.controlled.filter((entry) => typeof entry.prop === "string" && typeof entry.event === "string");
  const sidebar = controlled.find((entry) => entry.desktopToggle);
  const lines = [`function UiuxMount${mount.index}() {`, "  const slot = useRef<HTMLDivElement>(null);"];
  if (controlled.length > 0) {
    const initial = Object.fromEntries(controlled.map((entry) => [entry.prop, entry.initial]));
    lines.push(`  const [state, setState] = useState<Record<string, unknown>>(() => (${js(initial)}));`);
  }
  lines.push(`  const props: Record<string, unknown> = { ...${js(spec.props)} };`);
  for (const entry of controlled) {
    const prop = js(entry.prop);
    lines.push(`  props[${prop}] = state[${prop}];`);
    lines.push(`  props[${js(entry.event)}] = (value: unknown) => { setState((s) => ({ ...s, [${prop}]: typeof value === "boolean" ? value : !s[${prop}] })); uiuxEmit(slot.current, ${js(entry.event)}, [value]); };`);
  }
  for (const name of spec.callbacks) lines.push(`  props[${js(name)}] = (...args: unknown[]) => uiuxEmit(slot.current, ${js(name)}, args);`);
  const triggers = controlled.filter((entry) => !entry.initial && !entry.desktopToggle).map((entry) =>
    `<button type="button" className="uiux-host-trigger" onClick={() => setState((s) => ({ ...s, [${js(entry.prop)}]: true }))}>{${js(spec.label || "Open")}}</button>`);
  const mother = `<${component} {...(props as unknown as ComponentProps<typeof ${component}>)} />`;
  const content = sidebar
    ? `<UiuxSidebarFrame open={Boolean(state[${js(sidebar.prop)}])} labels={${js(sidebar.desktopToggle)}} onToggle={() => (props[${js(sidebar.event)}] as (value: boolean) => void)(!state[${js(sidebar.prop)}])}>${mother}</UiuxSidebarFrame>`
    : `${triggers.join("")}${mother}`;
  lines.push(
    "  return (",
    `    <div ref={slot}${sidebar ? ' style={{ height: "100%", minHeight: 0 }}' : ""} className=${spec.scheme === "dark" ? '"uiux-host-root dark" data-theme="dark"' : '"uiux-host-root"'} data-component-id={${js(mount.componentId)}}>${content}</div>`,
    "  );",
    "}",
  );
  return lines.join("\n");
}

export function buildReactPage(
  tree: PageTree,
  components: Map<string, HostPreparedComponent>,
  layout: Map<string, LaidOutComponent>,
  imports: PageImports,
): string {
  const componentImports: string[] = [];
  for (const mount of tree.mounts) {
    const component = components.get(mount.componentId)!;
    const placed = layout.get(mount.componentId);
    if (component.kind !== "react" || !placed?.entryPath) throw exportCompileError("A mounted component has no exported React entry file.", mount.componentId);
    componentImports.push(`import ${importName(component, mount.index)} from ${js(pageImport(imports.pagePath, placed.entryPath, false))};`);
  }
  const markup = jsxNodes(tree.nodes);
  const usesState = tree.mounts.some((mount) => mount.spec.controlled.length > 0);
  const usesSidebar = tree.mounts.some((mount) => mount.spec.controlled.some((entry) => entry.desktopToggle));
  const reactNames = [
    "useEffect",
    "useRef",
    ...(usesState ? ["useState"] : []),
    ...(usesSidebar ? ["createElement as h", "useLayoutEffect", "type ReactNode"] : []),
    ...(tree.mounts.length > 0 ? ["type ComponentProps"] : []),
    ...(markup.includes("as CSSProperties}") ? ["type CSSProperties"] : []),
  ];
  return [
    `import { ${reactNames.join(", ")} } from "react";`,
    ...imports.stylesheets.map((sheet) => `import ${js(sheet)};`),
    `import { wirePage } from ${js(imports.behaviorsImport)};`,
    ...componentImports,
    "",
    "function uiuxEmit(slot: HTMLElement | null, action: string, args: unknown[] = []): void {",
    '  const node = slot?.closest("[data-uiux-node]") ?? slot;',
    '  node?.dispatchEvent(new CustomEvent("uiux:action", { bubbles: true, detail: { nodeId: node.getAttribute("data-uiux-node"), action, args } }));',
    "}",
    "",
    ...(usesSidebar ? [sidebarFrameSource(true)] : []),
    ...tree.mounts.map((mount) => `${mountWrapper(mount)}\n`),
    "export function SynthesizedPage() {",
    "  const root = useRef<HTMLDivElement>(null);",
    "  useEffect(() => {",
    "    if (root.current) wirePage(root.current);",
    "  }, []);",
    "  return (",
    `    <div ref={root} className="uiux-export-root" data-uiux-wm=${js(EXPORT_WATERMARK_TOKEN)}>${markup}</div>`,
    "  );",
    "}",
    "",
    "export default SynthesizedPage;",
    "",
  ].join("\n");
}
