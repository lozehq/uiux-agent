import { getReactBitsVariant } from "./reactbits-variants.js";

interface RegistryItem {
  sourceId: string;
  name: string;
  slug: string;
  kind: string;
  registryType: string;
  framework: string;
  sourceUrl?: string;
  files?: ReadonlyArray<{ originalPath: string; sourcePath?: string }>;
}

export interface GalleryVersion {
  id: string;
  label: string;
  sound: boolean;
  group?: string;
}

type GalleryVariant = Omit<GalleryVersion, "id"> & { family: string; priority: number };

const shadcnStyles = new Map<string, { style: string; label: string; group: string; priority: number }>([
  ["shadcn", { style: "new-york-v4", label: "New York v4", group: "经典版", priority: 0 }],
]);
for (const [base, group] of [["base", "Base UI"], ["radix", "Radix UI"], ["aria", "React Aria"]] as const) {
  for (const label of ["Vega", "Nova", "Maia", "Lyra", "Mira", "Luma", "Rhea", "Sera"]) {
    const style = `${base}-${label.toLowerCase()}`;
    shadcnStyles.set(`shadcn-${style}`, { style, label, group, priority: shadcnStyles.size });
  }
}
for (const [style, label] of [["default", "Default（旧版）"], ["new-york", "New York（旧版）"]] as const) {
  shadcnStyles.set(`shadcn-${style}`, { style, label, group: "经典版", priority: shadcnStyles.size });
}

/** A gallery family follows a verified publication scheme, never a title or source-code similarity. */
export function getGalleryVariant(item: RegistryItem): GalleryVariant | null {
  const reactBits = getReactBitsVariant(item);
  if (reactBits) {
    const { family, label, priority, sound } = reactBits;
    return { family: `reactbits:${sound ? "sound" : "ui"}:${family}`, label, priority, sound };
  }

  if (!/^[a-z0-9][a-z0-9._-]*$/.test(item.name) || item.slug !== item.name) return null;
  const shadcn = shadcnStyles.get(item.sourceId);
  if (shadcn && item.framework === "react" && ["component", "block", "example"].includes(item.kind) &&
      item.sourceUrl === `https://ui.shadcn.com/r/styles/${shadcn.style}/${item.name}.json`) {
    return {
      family: `shadcn:${item.kind}:${item.registryType}:${item.name}`,
      label: shadcn.label, group: shadcn.group, priority: shadcn.priority, sound: false,
    };
  }

  const { framework } = item;
  if ((framework === "react" || framework === "vue") && item.sourceId === `goopui-${framework}` &&
      item.kind === "component" && item.registryType === "registry:ui" &&
      item.sourceUrl === `https://goop.timmcmasters.work/r/${framework}/${item.name}.json`) {
    const directory = `registry/goopui/ui/goop-${item.name}/`;
    const extension = framework === "react" ? ".tsx" : ".vue";
    const hasEntry = item.files?.some(({ sourcePath, originalPath }) => {
      const publishedPath = sourcePath ?? originalPath;
      return publishedPath.startsWith(directory) && publishedPath.endsWith(extension);
    });
    if (hasEntry) {
      return { family: `goopui:ui:${item.name}`, label: framework === "react" ? "React" : "Vue",
        priority: framework === "react" ? 0 : 1, sound: false };
    }
  }
  return null;
}
