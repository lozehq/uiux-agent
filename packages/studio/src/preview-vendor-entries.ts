import { animateVendorEntries } from "./preview-animate-runtime.js";
import { markdownVendorEntries } from "./preview-markdown-runtime.js";
import { additionalIconEntries } from "./preview-additional-icons.js";

/** Pinned, server-side npm runtimes for the Studio preview and its bound sandbox. */
function packageEntries(packageName: string, version: string, prefix: string, subpaths = [""]) {
  return subpaths.map((subpath) => ({
    packageName,
    version,
    moduleId: subpath ? `${packageName}/${subpath}` : packageName,
    versionedId: subpath ? `${packageName}@${version}/${subpath}` : `${packageName}@${version}`,
    name: subpath ? `${prefix}-${subpath.replace(/\.js$/, "").replaceAll("/", "-")}` : prefix,
  }));
}

function pinnedAlias(packageName: string, version: string, name: string, alias: string) {
  return packageEntries(packageName, version, name).map(entry => ({ ...entry, moduleId: alias }));
}

// Match the exact individual packages resolved by radix-ui@1.8.1. The legacy
// unified entry retains its own dependency graph and is never globally overridden.
const radixVersions = {
  slot: "1.5.0", label: "2.1.17", separator: "1.2.0", dialog: "1.3.1",
  tooltip: "1.4.1", "dropdown-menu": "2.2.1", select: "2.4.1",
  collapsible: "1.2.1", checkbox: "1.4.1", avatar: "1.3.1", popover: "1.3.1",
  switch: "1.4.1", accordion: "1.3.1", "use-controllable-state": "1.3.0",
  toggle: "1.2.1", "toggle-group": "1.2.1", tabs: "1.2.1", "scroll-area": "1.4.0",
  slider: "1.6.1", progress: "1.2.1", "radio-group": "1.5.1", toast: "1.3.1",
  "alert-dialog": "1.2.1", "hover-card": "1.2.1", "context-menu": "2.4.1",
  menubar: "1.2.1", "navigation-menu": "1.4.1", icons: "1.3.2", "aspect-ratio": "1.2.0",
} as const;

// Include the actual Web registry subpaths, not the packages' native/SSR adapters.
export const previewVendorEntries = [
  ...packageEntries("react-dom", "19.3.1", "react-dom", ["server"]),
  ...packageEntries("cobe", "2.2.1", "cobe"),
  ...pinnedAlias("cobe", "0.6.5", "cobe-0-6-5", "cobe-v0"),
  ...packageEntries("react-router-dom", "7.18.8", "react-router-dom"),
  ...packageEntries("hugeicons-react", "0.4.0", "hugeicons-react-legacy"),
  ...packageEntries("beautiful-mermaid", "1.1.3", "beautiful-mermaid"),
  ...packageEntries("qrcode.react", "4.2.0", "qrcode-react"),
  ...packageEntries("react-dropzone", "20.2.3", "react-dropzone"),
  ...packageEntries("tunnel-rat", "0.1.2", "tunnel-rat"),
  ...packageEntries("@xyflow/react", "13.1.0", "xyflow-react"),
  ...packageEntries("lenis", "1.3.31", "lenis", ["", "react"]),
  ...packageEntries("chrono-node", "2.10.3", "chrono-node"),
  ...packageEntries("@tsparticles/react", "3.0.0", "tsparticles-react"),
  ...packageEntries("@tsparticles/slim", "3.9.1", "tsparticles-slim"),
  ...packageEntries("react-stately", "3.51.0", "react-stately", ["useListData", "useAsyncList"]),
  ...packageEntries("@react-stately/data", "3.16.1", "react-stately-data"),
  ...packageEntries("@react-aria/i18n", "3.13.1", "react-aria-i18n"),
  ...packageEntries("d3-shape", "3.2.1", "d3-shape"),
  ...packageEntries("zustand", "5.1.0", "zustand", ["", "react/shallow"]),
  ...packageEntries("jotai", "3.1.0", "jotai", ["", "utils"]),
  ...packageEntries("little-date", "1.2.1", "little-date"),
  ...packageEntries("metal-fx", "2.0.11", "metal-fx"),
  ...packageEntries("@plop-ui/react", "0.15.1", "plop-ui-react"),
  ...packageEntries("embla-carousel-autoplay", "8.6.0", "embla-carousel-autoplay"),
  ...packageEntries("@formisch/react", "1.2.0", "formisch-react"),
  ...packageEntries("valibot", "1.6.0", "valibot"),
  ...packageEntries("@tanstack/react-form", "1.33.6", "tanstack-react-form"),
  ...packageEntries("react-payment-inputs", "1.2.0", "react-payment-inputs", ["", "images"]),
  ...packageEntries("@origin-space/image-cropper", "0.1.9", "origin-space-image-cropper"),
  ...packageEntries("@headless-tree/core", "1.8.1", "headless-tree-core"),
  ...packageEntries("@headless-tree/react", "1.8.1", "headless-tree-react"),
  ...packageEntries("gsap", "3.13.0", "gsap", ["", "ScrollTrigger", "SplitText", "ScrambleTextPlugin", "Draggable"]),
  ...packageEntries("@gsap/react", "2.1.2", "gsap-react"),
  ...packageEntries("react-router", "8.5.4", "react-router"),
  ...packageEntries("@tanstack/react-router", "1.171.0", "tanstack-react-router"),
  ...Object.entries(radixVersions).flatMap(([name, version]) =>
    packageEntries(`@radix-ui/react-${name}`, version, `radix-${name}`)),
  // Keep AI UI hooks, Markdown renderers and their providers on the same
  // browser graph. These entries are UI dependencies, not model credentials.
  ...packageEntries("@ai-sdk/react", "4.0.184", "ai-sdk-react"),
  ...packageEntries("ai", "7.0.179", "ai-sdk-core"),
  ...packageEntries("@assistant-ui/react-markdown", "0.14.26", "assistant-ui-react-markdown"),
  ...packageEntries("@assistant-ui/react-mcp", "0.1.29", "assistant-ui-react-mcp"),
  ...packageEntries("remark-gfm", "4.0.1", "remark-gfm"),
  ...packageEntries("react-markdown", "10.1.0", "react-markdown"),
  ...packageEntries("cuelume", "0.2.10", "cuelume"),
  ...packageEntries("ogl", "1.0.11", "ogl"),
  ...packageEntries("canvas-confetti", "1.9.4", "canvas-confetti"),
  ...packageEntries("matter-js", "0.20.0", "matter-js"),
  ...packageEntries("@number-flow/react", "0.6.2", "number-flow-react"),
  ...packageEntries("react-qr-code", "2.2.0", "react-qr-code"),
  ...packageEntries("react-use-measure", "2.1.7", "react-use-measure"),
  ...packageEntries("@floating-ui/dom", "1.8.0", "floating-ui-dom"),
  ...packageEntries("@floating-ui/react", "0.27.20", "floating-ui-react"),
  ...packageEntries("@internationalized/date", "3.12.4", "internationalized-date"),
  ...packageEntries("@react-stately/color", "3.10.1", "react-stately-color"),
  ...packageEntries("zod", "4.6.7", "zod-4"),
  ...pinnedAlias("zod", "3.25.76", "zod-3", "zod-legacy"),
  ...packageEntries("react-resizable-panels", "4.24.1", "react-resizable-panels"),
  ...pinnedAlias("react-resizable-panels", "3.0.6", "react-resizable-panels-3", "resizable-panels-legacy"),
  ...packageEntries("vaul", "1.1.2", "vaul"),
  ...packageEntries("@dnd-kit/core", "6.3.1", "dnd-kit-core"),
  ...packageEntries("@dnd-kit/modifiers", "9.0.0", "dnd-kit-modifiers"),
  ...packageEntries("@dnd-kit/sortable", "10.0.0", "dnd-kit-sortable"),
  ...packageEntries("@dnd-kit/utilities", "3.2.2", "dnd-kit-utilities"),
  ...packageEntries("@shadcn/react", "0.3.1", "shadcn-react", ["message-scroller", "questionnaire"]),
  ...packageEntries("@hookform/resolvers", "7.0.8", "hookform-resolvers", ["zod"]),
  ...packageEntries("react-hook-form", "7.92.0", "react-hook-form"),
  ...packageEntries("sonner", "2.0.8", "sonner"),
  ...packageEntries("react-day-picker", "10.0.2", "react-day-picker", ["", "locale"]),
  ...packageEntries("@daypicker/react", "10.0.2", "daypicker-react"),
  ...packageEntries("@daypicker/persian", "10.0.2", "daypicker-persian"),
  ...packageEntries("input-otp", "1.5.0", "input-otp"),
  ...packageEntries("date-fns", "4.4.0", "date-fns", ["", "locale"]),
  ...packageEntries("embla-carousel-react", "8.6.0", "embla-carousel-react"),
  ...packageEntries("border-beam", "1.4.1", "border-beam"),
  ...packageEntries("@phosphor-icons/react", "2.1.10", "phosphor-icons-react"),
  ...packageEntries("@heroicons/react", "2.2.0", "heroicons-react", [
    "16/solid", "20/solid", "24/outline", "24/solid",
  ]),
  ...packageEntries("react-icons", "5.7.0", "react-icons", [
    "fa6", "fa", "md", "io5", "hi2", "bs", "tb", "fi", "ri", "hi", "lu",
    "pi", "bi", "io", "go", "rx", "si", "fc", "ai", "gi", "gr", "im",
  ]),
  ...packageEntries("recharts", "3.11.0", "recharts-3-11-0"),
  ...pinnedAlias("recharts", "3.8.0", "recharts-3-8-0", "recharts-v38"),
  ...pinnedAlias("recharts", "2.15.4", "recharts-2-15-4", "recharts-v2"),
  ...packageEntries("@tanstack/react-table", "9.3.1", "tanstack-react-table-9"),
  ...pinnedAlias("@tanstack/react-table", "8.21.3", "tanstack-react-table-8", "tanstack-table-v8"),
  ...packageEntries("@tanstack/react-virtual", "3.14.28", "tanstack-react-virtual"),
  ...packageEntries("@qnot/core", "0.1.0", "qnot-core", ["", "formats/text"]),
  ...packageEntries("@qnot/react", "0.1.0", "qnot-react"),
  ...packageEntries("@tanstack/charts", "1.5.0", "tanstack-charts", [
    "", "crosshair", "focus/mark", "mark/decorative", "motion", "polar", "react/core", "react/tooltip",
    "scales/band", "scales/linear", "scales/point", "tooltip",
  ]),
  // Keep the reviewed registry entries in one graph so providers, compound
  // primitives and their consumers share the same Base UI runtime.
  ...packageEntries("@base-ui/react", "1.8.0", "base-ui", [
    "", "accordion", "alert-dialog", "autocomplete", "avatar", "button", "checkbox",
    "checkbox-group", "collapsible", "combobox", "context-menu", "dialog", "direction-provider",
    "drawer", "field", "fieldset", "form", "input", "menu", "menubar", "merge-props", "meter",
    "navigation-menu", "number-field", "otp-field", "popover", "preview-card", "progress",
    "radio", "radio-group", "scroll-area", "select", "separator", "slider", "switch", "tabs",
    "toast", "toggle", "toggle-group", "toolbar", "tooltip", "use-render",
  ]),
  ...packageEntries("@tabler/icons-react", "3.52.0", "tabler-icons-react"),
  ...packageEntries("radix-ui", "1.8.1", "radix-ui"),
  // Preserve the registry's explicit 1.4.3 pin without replacing the current Radix runtime.
  ...pinnedAlias("radix-ui", "1.4.3", "radix-ui-1-4-3", "radix-ui-legacy"),
  ...packageEntries("@paper-design/shaders-react", "0.0.82", "paper-design-shaders-react"),
  ...packageEntries("@hugeicons/core-free-icons", "4.4.0", "hugeicons-core-free-icons"),
  ...packageEntries("@hugeicons/react", "1.1.10", "hugeicons-react"),
  ...packageEntries("cmdk", "1.1.1", "cmdk"),
  ...packageEntries("tailwind-variants", "4.0.2", "tailwind-variants"),
  ...packageEntries("reka-ui", "2.11.0", "reka-ui"),
  ...packageEntries("vue-sonner", "2.0.0", "vue-sonner"),
  ...packageEntries("@use-gesture/react", "10.3.1", "use-gesture-react"),
  ...packageEntries("@react-three/fiber", "9.8.2", "react-three-fiber"),
  ...packageEntries("@react-three/drei", "10.7.7", "react-three-drei"),
  ...packageEntries("three-globe", "2.45.7", "three-globe"),
  ...packageEntries("three", "0.180.0", "three", [
    "", "examples/jsm/environments/RoomEnvironment.js", "examples/jsm/loaders/OBJLoader.js",
    "examples/jsm/geometries/RoundedBoxGeometry.js", "examples/jsm/postprocessing/EffectComposer.js",
    "examples/jsm/postprocessing/OutputPass.js", "examples/jsm/postprocessing/RenderPass.js",
    "examples/jsm/postprocessing/ShaderPass.js",
  ]),
];

const entriesByImport = new Map([...previewVendorEntries, ...animateVendorEntries, ...markdownVendorEntries, ...additionalIconEntries].flatMap((entry) => {
  // The npm alias is a build-only detail, not a public import specifier.
  const publicModule = entry.moduleId === entry.packageName || entry.moduleId.startsWith(entry.packageName + "/");
  const keys = publicModule ? [entry.moduleId, entry.versionedId] : [entry.versionedId];
  return keys.map((key) => [key, entry] as const);
}));

type PreviewVendorEntry = (typeof previewVendorEntries)[number];
const threeGraph = ["three", "@react-three/fiber", "@react-three/drei"]
  .map((name) => entriesByImport.get(name)!);
const gsapGraph = ["gsap", "@gsap/react"].map(name => entriesByImport.get(name)!);
const headlessTreeGraph = ["@headless-tree/core", "@headless-tree/react"].map(name => entriesByImport.get(name)!);
const formischGraph = ["@formisch/react", "valibot"].map(name => entriesByImport.get(name)!);
const emblaGraph = ["embla-carousel-react", "embla-carousel-autoplay"].map(name => entriesByImport.get(name)!);
const statelyGraph = ["react-stately/useListData", "@react-stately/data"].map(name => entriesByImport.get(name)!);
const tsparticlesGraph = ["@tsparticles/react", "@tsparticles/slim"].map(name => entriesByImport.get(name)!);

function acceptsLocalVersion(entry: PreviewVendorEntry, dependencies: readonly string[]) {
  const prefix = entry.packageName + "@";
  const declared = dependencies.find((dependency) => dependency.startsWith(prefix));
  const version = declared?.slice(prefix.length);
  if (!version || [entry.version, "^" + entry.version, "~" + entry.version].includes(version)) return true;
  // Only accept additional ranges observed in the reviewed registry contracts.
  if (entry.packageName === "@hugeicons/core-free-icons" && entry.version === "4.4.0") {
    return version === "^4.3.3";
  }
  if (entry.packageName === "radix-ui" && entry.version === "1.8.1") {
    return version === "^1.4.3";
  }
  if (entry.packageName === "@internationalized/date" && entry.version === "3.12.4") {
    return version === "^3.12.1";
  }
  if (entry.packageName === "react-resizable-panels" && entry.version === "4.24.1") {
    return ["^4", "^4.14.2", "^4.15.0"].includes(version);
  }
  if (entry.packageName === "recharts" && entry.version === "3.11.0") {
    return version === "^3.10.1" || version === "^3.9.2";
  }
  if (entry.packageName === "@tanstack/react-table") {
    return (entry.version === "8.21.3" && version === "^8.0.0") ||
      (entry.version === "9.3.1" && version === "^9.2.6");
  }
  if (entry.packageName === "cobe" && entry.version === "0.6.5") {
    return version === "^0.6.4";
  }
  if (entry.packageName === "@react-three/fiber" && entry.version === "9.8.2") {
    return version === "^9.3.0";
  }
  if (entry.packageName === "@react-three/drei" && entry.version === "10.7.7") {
    return version === "^10.7.4";
  }
  return false;
}

export function getLocalPreviewVendorEntry(specifier: string, dependencies: readonly string[] = []) {
  const entry = entriesByImport.get(specifier);
  if (!entry || !acceptsLocalVersion(entry, dependencies)) return undefined;
  // Canvas, hook consumers and Three types must use the same graph. Don't mix a
  // different peer version explicitly requested by a component with our local stack.
  if (threeGraph.some((peer) => peer.packageName === entry.packageName) &&
      threeGraph.some((peer) => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (gsapGraph.some(peer => peer.packageName === entry.packageName) &&
      gsapGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (headlessTreeGraph.some(peer => peer.packageName === entry.packageName) &&
      headlessTreeGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (formischGraph.some(peer => peer.packageName === entry.packageName) &&
      formischGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (emblaGraph.some(peer => peer.packageName === entry.packageName) &&
      emblaGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (statelyGraph.some(peer => peer.packageName === entry.packageName) &&
      statelyGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  if (tsparticlesGraph.some(peer => peer.packageName === entry.packageName) &&
      tsparticlesGraph.some(peer => !acceptsLocalVersion(peer, dependencies))) return undefined;
  return entry;
}
