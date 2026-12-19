import type { ReactPreviewFixture } from "./preview-fixtures.js";

// Only the audited Radix publications share this provider contract.
// Base UI and React Aria have different primitives and must not inherit it.
export const shadcnPreviewStyles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"] as const;
const sources = new Set(shadcnPreviewStyles.map(style => `shadcn-radix-${style}`));
const sidebarSources = new Set([
  ...sources, ...shadcnPreviewStyles.flatMap(style => [`shadcn-aria-${style}`, `shadcn-base-${style}`]),
  "shadcn", "shadcn-default", "shadcn-new-york", "obsidianui", "goopui-react", "cossui", "watermelon",
]);
const scrollableEntries = new Set([
  "dashboard-01", "sidebar-07", "sidebar-08", "sidebar-inset-example", "tooltip-example",
  "button-group-example", "input-group-example", "kbd-example", "preview",
]);

/** Only gallery thumbnails need a scrollable stage. Keep the inspector's native layout. */
export function needsRadixScrollStage(sourceId: string, slug: string): boolean {
  return (sources.has(sourceId) && scrollableEntries.has(slug)) ||
    (sourceId === "shadcn" && slug === "input-group-demo");
}

// Original, local sample portrait for the registry's missing demonstration asset.
export const sampleAvatar = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
  <rect width="80" height="80" rx="16" fill="#d5e3ef"/>
  <path d="M7 80Q10 55 40 55T73 80" fill="#29485d"/>
  <ellipse cx="40" cy="34" rx="16" ry="20" fill="#e9b98d"/>
  <path d="M23 34Q18 9 40 10Q61 9 57 33L49 22Q38 30 26 26Z" fill="#273443"/>
  <circle cx="34" cy="35" r="1.5" fill="#273443"/><circle cx="46" cy="35" r="1.5" fill="#273443"/>
  <path d="M35 44Q40 48 45 44" fill="none" stroke="#84533d" stroke-width="1.5" stroke-linecap="round"/>
</svg>`)}`;

const avatarFiles = new Set([
  "dashboard-01/app-sidebar.tsx", "sidebar-07/app-sidebar.tsx", "sidebar-08/app-sidebar.tsx",
  "sidebar-09/app-sidebar.tsx", "sidebar-12/app-sidebar.tsx", "sidebar-15/sidebar-right.tsx",
  "sidebar-16/app-sidebar.tsx", "sidebar-icon-example/sidebar-icon-example.tsx",
]);

/** Adapt reviewed virtual modules only. Never change the catalog file or the browser's cookie API. */
export function adaptRadixPreviewModule(sourceId: string, virtualPath: string, content: string): string {
  if (!sidebarSources.has(sourceId)) return content;
  const prefix = `/vault/${sourceId}/`;
  if (!virtualPath.startsWith(prefix)) return content;
  const relative = virtualPath.slice(prefix.length);
  const goop = sourceId === "goopui-react";
  if (relative === (goop ? "sidebar/GoopSidebar.tsx" : "sidebar/sidebar.tsx")) {
    // Only omit the known state-persistence statement, after the native React state update.
    if (sourceId === "cossui") {
      const write = `await cookieStore.set({
        expires: Date.now() + SIDEBAR_COOKIE_MAX_AGE * 1000,
        name: SIDEBAR_COOKIE_NAME,
        path: "/",
        value: String(openState),
      });`;
      return content.replace(write.replaceAll("\n", content.includes("\r\n") ? "\r\n" : "\n"), "");
    }
    const persistence = goop
      ? 'document.cookie = `${SIDEBAR_COOKIE_NAME}=${next}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`'
      : 'document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`';
    return content.split("\n").map(line => {
      const statement = line.trim();
      return statement === persistence || statement === persistence + ";" ? "" : line;
    }).join("\n");
  }
  if (sources.has(sourceId) && avatarFiles.has(relative)) {
    return content.replaceAll('avatar: "/avatars/shadcn.jpg"', `avatar: ${JSON.stringify(sampleAvatar)}`);
  }
  return content;
}

const tooltip: ReactPreviewFixture = {
  exportName: "Tooltip",
  render: `<TargetMod.TooltipProvider>
    <Component {...props}>
      <TargetMod.TooltipTrigger asChild>
        <button type="button" className="rounded-md border border-border bg-background px-4 py-2 text-sm text-foreground">
          Hover or focus
        </button>
      </TargetMod.TooltipTrigger>
      <TargetMod.TooltipContent>Tooltip</TargetMod.TooltipContent>
    </Component>
  </TargetMod.TooltipProvider>`,
};

export const nativeSidebarFixture: ReactPreviewFixture = {
  exportName: "Sidebar",
  render: `<TargetMod.SidebarProvider className="min-h-0 h-dvh w-full">
    <Component {...props}>
      <TargetMod.SidebarHeader>
        <TargetMod.SidebarGroupLabel>Workspace</TargetMod.SidebarGroupLabel>
      </TargetMod.SidebarHeader>
      <TargetMod.SidebarContent>
        <TargetMod.SidebarGroup>
          <TargetMod.SidebarMenu>
            {["Overview", "Projects", "Settings"].map((label, index) => (
              <TargetMod.SidebarMenuItem key={label}>
                <TargetMod.SidebarMenuButton isActive={index === 0}>
                  <span>{label}</span>
                </TargetMod.SidebarMenuButton>
              </TargetMod.SidebarMenuItem>
            ))}
          </TargetMod.SidebarMenu>
        </TargetMod.SidebarGroup>
      </TargetMod.SidebarContent>
    </Component>
    <TargetMod.SidebarInset className="min-w-0">
      <div className="flex items-center gap-2 p-3">
        <TargetMod.SidebarTrigger />
        <span className="text-sm text-foreground">Workspace</span>
      </div>
    </TargetMod.SidebarInset>
  </TargetMod.SidebarProvider>`,
};

// These entries already own their sidebar context. Supply only the missing
// tooltip context using the exact package imported by the registry primitive.
const tooltipContext: ReactPreviewFixture = {
  runInDemo: true,
  setup: `import { Tooltip as RadixTooltip } from "radix-ui";`,
  render: `<RadixTooltip.Provider delayDuration={0}>
    <Component {...props} />
  </RadixTooltip.Provider>`,
};

// Keep the native pagination and alignment controls intact. On narrow cards,
// reclaim excess padding and let only the card contents scroll horizontally.
const buttonGroupExample: ReactPreviewFixture = {
  ...tooltipContext,
  render: `<RadixTooltip.Provider delayDuration={0}>
    <div data-preview-button-groups="" className="w-full min-w-0 max-w-full">
      <style>{\`
        [data-preview-button-groups] [data-slot="example-content"] {
          max-width: 100%;
          overflow-x: auto;
          overscroll-behavior-x: contain;
          scroll-padding-inline: 0.75rem;
        }
        @media (max-width: 540px) {
          [data-preview-button-groups] [data-slot="example-content"] {
            padding-inline: clamp(0.75rem, 4vw, 1.5rem);
            padding-block: 1.5rem;
          }
        }
      \`}</style>
      <Component {...props} />
    </div>
  </RadixTooltip.Provider>`,
};

const toggleGroup: ReactPreviewFixture = {
  exportName: "ToggleGroup",
  props: { type: "single", defaultValue: "week", variant: "outline", "aria-label": "Time range" },
  render: `<Component {...props}>
    <TargetMod.ToggleGroupItem value="day">Day</TargetMod.ToggleGroupItem>
    <TargetMod.ToggleGroupItem value="week">Week</TargetMod.ToggleGroupItem>
    <TargetMod.ToggleGroupItem value="month">Month</TargetMod.ToggleGroupItem>
  </Component>`,
};

const entries: Readonly<Record<string, ReactPreviewFixture>> = {
  tooltip,
  "toggle-group": toggleGroup,
  "button-group-example": buttonGroupExample,
  "input-group-example": tooltipContext,
  "kbd-example": tooltipContext,
  preview: tooltipContext,
  sidebar: nativeSidebarFixture,
  "dashboard-01": tooltipContext,
  "sidebar-07": tooltipContext,
  "sidebar-08": tooltipContext,
  "sidebar-09": tooltipContext,
  "sidebar-16": tooltipContext,
  "sidebar-icon-example": tooltipContext,
  "sidebar-inset-example": tooltipContext,
  "tooltip-example": tooltipContext,
};

export const radixPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  ...Object.fromEntries(shadcnPreviewStyles.flatMap(style =>
    Object.entries(entries).map(([slug, fixture]) => [`shadcn-radix-${style}/${slug}`, fixture]),
  )),
  ...Object.fromEntries(["shadcn", "shadcn-default", "shadcn-new-york"].flatMap(source => [
    [`${source}/tooltip`, tooltip], [`${source}/toggle-group`, toggleGroup],
  ])),
  "obsidianui/toggle-group": toggleGroup,
  "originui/toggle-group": toggleGroup,
  "goopui-react/tooltip": {
    exportName: "GoopTooltip",
    render: `<TargetMod.GoopTooltipProvider>
      <Component {...props}>
        <TargetMod.GoopTooltipTrigger className="rounded-md border bg-background px-4 py-2 text-sm text-foreground">
          Hover or focus
        </TargetMod.GoopTooltipTrigger>
        <TargetMod.GoopTooltipContent>Tooltip</TargetMod.GoopTooltipContent>
      </Component>
    </TargetMod.GoopTooltipProvider>`,
  },
  "shadcn/button-group-input-group": tooltipContext,
  "shadcn/input-group-demo": tooltipContext,
  "shadcn/input-group-label": tooltipContext,
  "shadcn/input-group-tooltip": tooltipContext,
  "shadcn/kbd-tooltip": tooltipContext,
  "shadcn/tooltip-demo": tooltipContext,
};
