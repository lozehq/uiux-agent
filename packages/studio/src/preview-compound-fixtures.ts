import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { localThreadSetup } from "./preview-ai-fixtures.js";
import { blocksPreviewFixtures } from "./preview-blocks-fixtures.js";
import { messageScrollerFixture } from "./preview-composition-fixtures.js";
import { nativeSidebarFixture, shadcnPreviewStyles } from "./preview-radix-fixtures.js";

function resizable(prefix: "" | "Goop"): ReactPreviewFixture {
  return {
    exportName: `${prefix}ResizablePanelGroup`,
    props: { orientation: "horizontal" },
    render: `<div style={{width:"100%", maxWidth:720, height:"min(320px, 78dvh)"}} className="overflow-hidden rounded-lg border">
      <Component {...props}>
        <TargetMod.${prefix}ResizablePanel defaultSize="36%" minSize="20%">
          <div className="flex h-full items-center justify-center bg-muted p-2 text-sm">Explorer</div>
        </TargetMod.${prefix}ResizablePanel>
        <TargetMod.${prefix}ResizableHandle withHandle />
        <TargetMod.${prefix}ResizablePanel minSize="25%">
          <div className="flex h-full items-center justify-center p-2 text-sm">Editor</div>
        </TargetMod.${prefix}ResizablePanel>
      </Component>
    </div>`,
  };
}

const panelGroup = resizable("");

// The v3 panel API takes numeric percentages and direction, unlike v4.
const legacyPanelGroup: ReactPreviewFixture = {
  exportName: "ResizablePanelGroup",
  props: { direction: "horizontal" },
  render: `<div className="w-full min-w-0 overflow-hidden rounded-lg border"
    style={{ maxWidth: 720, height: "min(320px, 78dvh)" }}>
    <Component {...props}>
      <TargetMod.ResizablePanel defaultSize={36} minSize={20}>
        <div className="flex h-full items-center justify-center bg-muted p-2 text-sm">Explorer</div>
      </TargetMod.ResizablePanel>
      <TargetMod.ResizableHandle withHandle />
      <TargetMod.ResizablePanel defaultSize={64} minSize={25}>
        <div className="flex h-full items-center justify-center p-2 text-sm">Editor</div>
      </TargetMod.ResizablePanel>
    </Component>
  </div>`,
};
const goopSidebar: ReactPreviewFixture = {
  exportName: "GoopSidebar",
  entryFile: "GoopSidebar.tsx",
  render: `<TargetMod.GoopSidebarProvider className="min-h-0 h-dvh w-full">
    <Component {...props}>
      <TargetMod.GoopSidebarHeader>Workspace</TargetMod.GoopSidebarHeader>
      <TargetMod.GoopSidebarContent>
        <TargetMod.GoopSidebarGroup>
          <TargetMod.GoopSidebarMenu>
            {["Overview", "Projects", "Settings"].map((label, index) => (
              <TargetMod.GoopSidebarMenuItem key={label}>
                <TargetMod.GoopSidebarMenuButton isActive={index === 0}>{label}</TargetMod.GoopSidebarMenuButton>
              </TargetMod.GoopSidebarMenuItem>
            ))}
          </TargetMod.GoopSidebarMenu>
        </TargetMod.GoopSidebarGroup>
      </TargetMod.GoopSidebarContent>
    </Component>
    <TargetMod.GoopSidebarInset className="min-w-0">
      <div className="flex items-center gap-2 p-3"><TargetMod.GoopSidebarTrigger />Workspace</div>
    </TargetMod.GoopSidebarInset>
  </TargetMod.GoopSidebarProvider>`,
};

const fixtures: Record<string, ReactPreviewFixture> = {
  ...blocksPreviewFixtures,
  "shadcn/sidebar": nativeSidebarFixture,
  "shadcn-default/sidebar": nativeSidebarFixture,
  "shadcn-new-york/sidebar": nativeSidebarFixture,
  "obsidianui/sidebar": { ...nativeSidebarFixture, entryFile: "sidebar.tsx" },
  "cossui/sidebar": nativeSidebarFixture,
  "goopui-react/sidebar": goopSidebar,
  "goopui-react/resizable": { ...resizable("Goop"), entryFile: "GoopResizable.tsx" },
  "shadcn/resizable": panelGroup,
  "shadcn-default/resizable": legacyPanelGroup,
  "shadcn-new-york/resizable": legacyPanelGroup,
  "obsidianui/resizable": legacyPanelGroup,
  "assistant-ui/threadlist-sidebar": {
    exportName: "ThreadListSidebar",
    entryFile: "threadlist-sidebar.aui.tsx",
    setup: localThreadSetup + `
      import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
      import { Tooltip as PreviewTooltip } from "radix-ui";`,
    render: `<LocalThread>
      <PreviewTooltip.Provider delayDuration={0}>
        <SidebarProvider className="min-h-0 h-dvh w-full">
          <Component {...props} />
          <SidebarInset className="min-w-0">
            <div className="flex items-center gap-2 p-3"><SidebarTrigger />Conversations</div>
          </SidebarInset>
        </SidebarProvider>
      </PreviewTooltip.Provider>
    </LocalThread>`,
  },
};

for (const style of shadcnPreviewStyles) {
  for (const family of ["aria", "base", "radix"]) {
    const source = `shadcn-${family}-${style}`;
    fixtures[`${source}/resizable`] = panelGroup;
    fixtures[`${source}/message-scroller`] = messageScrollerFixture;
    // Radix sidebar entries are already registered in preview-radix-fixtures.
    if (family !== "radix") fixtures[`${source}/sidebar`] = nativeSidebarFixture;
  }
}

export const compoundPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = fixtures;
