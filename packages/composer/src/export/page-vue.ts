import type { HostPreparedComponent } from "../plane-b/host-runtime.js";
import { pageImport, type LaidOutComponent } from "./export-layout.js";
import { EXPORT_WATERMARK_TOKEN, exportCompileError } from "./export-types.js";
import type { PageImports } from "./page-react.js";
import { serializeHtml, type PageMount, type PageTree } from "./page-tree.js";

/**
 * Vue host page: the preview markup is the template almost as it is (a Vue
 * template is HTML); each mount slot becomes the mother component with the
 * same props, and callbacks raise `uiux:action` like the preview runtime.
 */
const js = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

function mountScript(mount: PageMount): string {
  const callbacks = mount.spec.callbacks.map((name) => `  ${js(name)}: () => uiuxEmit(uiuxSlot${mount.index}.value, ${js(name)}),`);
  return [
    `const uiuxSlot${mount.index} = ref<HTMLElement | null>(null);`,
    `const uiuxProps${mount.index}: Record<string, unknown> = {`,
    `  ...${js(mount.spec.props)},`,
    ...callbacks,
    "};",
  ].join("\n");
}

export function buildVuePage(
  tree: PageTree,
  components: Map<string, HostPreparedComponent>,
  layout: Map<string, LaidOutComponent>,
  imports: PageImports,
): string {
  const componentImports = tree.mounts.map((mount) => {
    const component = components.get(mount.componentId);
    const placed = layout.get(mount.componentId);
    if (component?.kind !== "vue" || !placed?.entryPath) throw exportCompileError("A mounted component has no exported Vue entry file.", mount.componentId);
    return `import UiuxC${mount.index} from ${js(pageImport(imports.pagePath, placed.entryPath, true))};`;
  });
  const template = serializeHtml(tree.nodes, {
    vue: true,
    renderMount: (mount) => `<div ref="uiuxSlot${mount.index}" class="uiux-host-root${mount.spec.scheme === "dark" ? ' dark" data-theme="dark' : ""}" data-component-id="${mount.componentId.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"><UiuxC${mount.index} v-bind="uiuxProps${mount.index}" /></div>`,
  });
  return [
    '<script setup lang="ts">',
    'import { onMounted, ref } from "vue";',
    ...imports.stylesheets.map((sheet) => `import ${js(sheet)};`),
    `import { wirePage } from ${js(imports.behaviorsImport)};`,
    ...componentImports,
    "",
    "function uiuxEmit(slot: HTMLElement | null, action: string): void {",
    '  const node = slot?.closest("[data-uiux-node]") ?? slot;',
    '  node?.dispatchEvent(new CustomEvent("uiux:action", { bubbles: true, detail: { nodeId: node.getAttribute("data-uiux-node"), action } }));',
    "}",
    "",
    "const uiuxRoot = ref<HTMLElement | null>(null);",
    ...tree.mounts.map(mountScript),
    "onMounted(() => {",
    "  if (uiuxRoot.value) wirePage(uiuxRoot.value);",
    "});",
    "</script>",
    "",
    "<template>",
    `  <div ref="uiuxRoot" class="uiux-export-root" data-uiux-wm="${EXPORT_WATERMARK_TOKEN}">${template}</div>`,
    "</template>",
    "",
  ].join("\n");
}
