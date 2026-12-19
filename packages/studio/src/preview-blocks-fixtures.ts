import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { sampleAvatar } from "./preview-radix-fixtures.js";

// These Blocks.so publications use Base UI render props and array-valued
// toggle groups. Their own page modules already supply the sidebar context.
const entries: Readonly<Record<string, string>> = {
  "dashboard-01": "page.tsx",
  "sidebar-01": "index.tsx",
  "sidebar-02": "index.tsx",
  "sidebar-03": "index.tsx",
  "sidebar-05": "page.tsx",
  "sidebar-06": "page.tsx",
};

const primitives = new Set([
  "avatar", "button", "collapsible", "command", "dialog", "dropdown-menu",
  "field", "input", "input-group", "popover", "progress", "separator",
  "sidebar", "table", "toggle-group", "tooltip",
]);

function blockPath(virtualPath: string) {
  const prefix = "/vault/blocks-so/";
  if (!virtualPath.startsWith(prefix)) return undefined;
  const relative = virtualPath.slice(prefix.length);
  const split = relative.indexOf("/");
  if (split < 1) return undefined;
  const slug = relative.slice(0, split);
  if (!Object.hasOwn(entries, slug)) return undefined;
  return { slug, fileName: relative.slice(split + 1) };
}

/** Resolve only reviewed imports issued by the six known block modules. */
export function blocksPreviewPrimitive(importer: string, specifier: string): string | undefined {
  if (!blockPath(importer)) return undefined;
  const prefix = "@/components/ui/";
  if (!specifier.startsWith(prefix)) return undefined;
  const slug = specifier.slice(prefix.length);
  return primitives.has(slug) ? `@/registry/base-maia/ui/${slug}` : undefined;
}

/** Adapt virtual preview copies only, never the source held in the catalog. */
export function adaptBlocksPreviewModule(virtualPath: string, content: string): string {
  const block = blockPath(virtualPath);
  if (!block) return content;
  const { slug, fileName } = block;
  // Base UI GroupLabel requires a Menu.Group ancestor. Only the reviewed
  // standalone-label menus need this; the dashboard already groups its labels.
  const notifications = (slug === "sidebar-02" || slug === "sidebar-03") && fileName === "nav-notifications.tsx";
  const standaloneMenu = (slug === "sidebar-01" && fileName === "nav-footer.tsx") ||
    notifications ||
    (["sidebar-02", "sidebar-03", "sidebar-05", "sidebar-06"].includes(slug) && fileName === "team-switcher.tsx");
  if (standaloneMenu && !content.includes("<DropdownMenuGroup") && !content.includes("data-preview-menu-group")) {
    const grouped = content.replace(
      /(<DropdownMenuContent\b[^>]*>)(\s*<DropdownMenuLabel\b[\s\S]*?<\/DropdownMenuLabel>[\s\S]*?)(<\/DropdownMenuContent>)/g,
      '$1<PreviewMenuGroup data-preview-menu-group="">$2</PreviewMenuGroup>$3',
    );
    if (grouped !== content) {
      content = `import { DropdownMenuGroup as PreviewMenuGroup } from "@/components/ui/dropdown-menu";\n` + grouped;
    }
  }
  if (notifications) {
    // The drawer leaves too little space beside the bell for a 320px popup.
    // Use the same responsive state as the native sidebar and keep desktop placement.
    const popup = '<DropdownMenuContent className="my-6 w-80" side="right">';
    const body = /\bnotifications: Notification\[\];\s*\}\) \{\s*return \(/;
    if (content.includes(popup) && body.test(content)) {
      content = `import { useSidebar as usePreviewSidebar } from "@/components/ui/sidebar";\n` +
        content.replace(body, match => match.replace("return (", "const { isMobile: previewMobile } = usePreviewSidebar();\n  return ("))
          .replace(popup, `<DropdownMenuContent
            data-preview-notifications=""
            className="w-80 min-w-0 max-w-[calc(100dvw-1rem)] md:my-6"
            side={previewMobile ? "bottom" : "right"}
            align={previewMobile ? "center" : "start"}
          >`);
    }
  }
  if (fileName === "app-sidebar.tsx") {
    if (["sidebar-01", "sidebar-05", "sidebar-06"].includes(slug)) {
      content = content.replaceAll("/avatar-01.png", sampleAvatar);
    }
    if (slug === "sidebar-02" || slug === "sidebar-03") {
      for (const index of ["01", "02", "03"]) {
        content = content.replaceAll(`/avatars/${index}.png`, sampleAvatar);
      }
    }
  }
  if (slug === "dashboard-01" && fileName === "dashboard-header.tsx") {
    content = content.replaceAll("https://i.pravatar.cc/96?img=47", sampleAvatar);
  }
  if ((slug === "sidebar-02" || slug === "sidebar-03") && fileName === "index.tsx") {
    // The original trigger is inside the drawer, so a closed mobile drawer
    // otherwise has no pointer-accessible way to open it.
    const inset = '<SidebarInset className="flex flex-col" />';
    if (content.includes(inset)) {
      content = `import { SidebarTrigger as PreviewMobileTrigger } from "@/components/ui/sidebar";\n` +
        content.replace(inset, `<SidebarInset className="flex flex-col">
          <div data-preview-mobile-trigger="" className="flex items-center gap-2 p-3 md:hidden">
            <PreviewMobileTrigger />
            <span className="text-sm text-foreground">Navigation</span>
          </div>
        </SidebarInset>`);
    }
  }
  return content;
}

export const blocksPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> =
  Object.fromEntries(Object.entries(entries).map(([slug, entryFile]) => {
    const fixture: ReactPreviewFixture = {
      entryFile,
      exportName: "default",
      setup: `import { Tooltip as PreviewTooltip } from "@base-ui/react/tooltip";`,
      render: slug === "sidebar-05"
        ? `<PreviewTooltip.Provider delay={0}>
            <div data-preview-double-sidebar="" className="w-full min-w-0 max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Sidebar panels">
              <div style={{ minWidth: "34rem" }}><Component {...props} /></div>
            </div>
          </PreviewTooltip.Provider>`
        : `<PreviewTooltip.Provider delay={0}><Component {...props} /></PreviewTooltip.Provider>`,
    };
    return [`blocks-so/${slug}`, fixture];
  }));
