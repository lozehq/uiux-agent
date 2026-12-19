import type { ReactPreviewFixture } from "./preview-fixtures.js";

const trigger = "rounded-lg border bg-background px-4 py-2 text-sm font-medium text-foreground";

function overlay(name: "GoopAlertDialog" | "GoopDialog" | "GoopDrawer" | "GoopSheet"): ReactPreviewFixture {
  const alert = name === "GoopAlertDialog";
  // Set positioning before the animation engine measures the portal host.
  // Tailwind's browser runtime may not have applied the fixed class yet.
  const position = alert || name === "GoopDialog" ? 'position: "fixed", ' : "";
  const actions = alert
    ? `<TargetMod.GoopAlertDialogCancel>Cancel</TargetMod.GoopAlertDialogCancel>
       <TargetMod.GoopAlertDialogAction>Confirm</TargetMod.GoopAlertDialogAction>`
    : `<TargetMod.${name}Close className="${trigger}">Close</TargetMod.${name}Close>`;

  return {
    entryFile: `${name}.tsx`,
    exportName: name,
    render: `<Component defaultOpen>
      <TargetMod.${name}Trigger className="${trigger}">Open panel</TargetMod.${name}Trigger>
      <TargetMod.${name}Content style={{ ${position}maxHeight: "calc(100dvh - 16px)", overflowY: "auto" }}>
        <TargetMod.${name}Header>
          <TargetMod.${name}Title>${alert ? "Save changes?" : "Workspace settings"}</TargetMod.${name}Title>
          <TargetMod.${name}Description>
            Review your project preferences.
          </TargetMod.${name}Description>
        </TargetMod.${name}Header>
        <TargetMod.${name}Footer>
          ${actions}
        </TargetMod.${name}Footer>
      </TargetMod.${name}Content>
    </Component>`,
  };
}

function menu(name: "GoopDropdownMenu" | "GoopContextMenu"): ReactPreviewFixture {
  const context = name === "GoopContextMenu";
  const prompt = context ? "Right-click here" : "Open menu";
  const classes = context
    ? "flex h-28 w-full max-w-xs select-none items-center justify-center rounded-xl border border-dashed text-sm"
    : trigger;
  return {
    entryFile: `${name}.tsx`,
    exportName: name,
    setup: `
      function GoopMenuPreview({ Component }) {
        const [action, setAction] = React.useState("${prompt}");
        return (
          <Component>
            <TargetMod.${name}Trigger className="${classes}" data-preview-menu-trigger="">
              <span aria-live="polite">{action}</span>
            </TargetMod.${name}Trigger>
            <TargetMod.${name}Content collisionPadding={8}>
              <TargetMod.${name}Item onSelect={() => setAction("Copied")}>Copy</TargetMod.${name}Item>
              <TargetMod.${name}Item onSelect={() => setAction("Duplicated")}>Duplicate</TargetMod.${name}Item>
              <TargetMod.${name}Separator />
              <TargetMod.${name}Item onSelect={() => setAction("${prompt}")}>Reset</TargetMod.${name}Item>
            </TargetMod.${name}Content>
          </Component>
        );
      }
    `,
    render: `<GoopMenuPreview Component={Component} />`,
  };
}

export const goopReactFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "goopui-react/alert-dialog": overlay("GoopAlertDialog"),
  "goopui-react/dialog": overlay("GoopDialog"),
  "goopui-react/drawer": overlay("GoopDrawer"),
  "goopui-react/sheet": overlay("GoopSheet"),
  "goopui-react/context-menu": menu("GoopContextMenu"),
  "goopui-react/dropdown-menu": menu("GoopDropdownMenu"),

  "goopui-react/collapsible": {
    entryFile: "GoopCollapsible.tsx",
    exportName: "GoopCollapsible",
    render: `<Component defaultOpen className="w-full max-w-xs rounded-xl border p-4">
      <TargetMod.GoopCollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">
        Project details
        <span aria-hidden="true">⌄</span>
      </TargetMod.GoopCollapsibleTrigger>
      <TargetMod.GoopCollapsibleContent>
        <p className="pt-3 text-sm text-muted-foreground">Review the latest design updates.</p>
      </TargetMod.GoopCollapsibleContent>
    </Component>`,
  },

  "goopui-react/popover": {
    entryFile: "GoopPopover.tsx",
    exportName: "GoopPopover",
    render: `<Component>
      <TargetMod.GoopPopoverTrigger className="${trigger}">Project details</TargetMod.GoopPopoverTrigger>
      <TargetMod.GoopPopoverContent
        side="bottom" align="center" collisionPadding={8}
        style={{ width: "min(16rem, calc(100vw - 24px))" }}
      >
        <TargetMod.GoopPopoverHeader>
          <TargetMod.GoopPopoverTitle>Workspace</TargetMod.GoopPopoverTitle>
          <TargetMod.GoopPopoverDescription>Three active projects</TargetMod.GoopPopoverDescription>
        </TargetMod.GoopPopoverHeader>
      </TargetMod.GoopPopoverContent>
    </Component>`,
  },

  "goopui-react/carousel": {
    entryFile: "GoopCarousel.tsx",
    exportName: "GoopCarousel",
    render: `<div className="w-full min-w-0 max-w-lg" style={{ paddingInline: "3.25rem" }}>
      <Component className="w-full min-w-0" aria-label="Project stages" tabIndex={0} opts={{ loop: false }}>
        <TargetMod.GoopCarouselContent>
          {["Research", "Design", "Development", "Delivery"].map((title, index) => (
            <TargetMod.GoopCarouselItem key={title} data-preview-slide={index} aria-label={title}>
              <div
                data-goop-surface=""
                className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card text-card-foreground"
                style={{ height: "min(14rem, 58dvh)" }}
              >
                <span className="text-3xl font-semibold">{String(index + 1).padStart(2, "0")}</span>
                <span className="text-sm">{title}</span>
              </div>
            </TargetMod.GoopCarouselItem>
          ))}
        </TargetMod.GoopCarouselContent>
        <TargetMod.GoopCarouselPrevious aria-label="Previous slide" />
        <TargetMod.GoopCarouselNext aria-label="Next slide" />
      </Component>
    </div>`,
  },

  "goopui-react/sonner": {
    entryFile: "GoopToaster.tsx",
    exportName: "GoopToaster",
    setup: `
      import { toast as goopToast } from "sonner";

      function GoopToastPreview({ Component }) {
        const id = React.useId();
        const show = React.useCallback(() => {
          goopToast.success("Changes saved", {
            id,
            description: "Your workspace is up to date.",
            duration: Infinity,
            closeButton: true,
          });
        }, [id]);
        React.useEffect(() => {
          show();
          return () => { goopToast.dismiss(id); };
        }, [show, id]);
        return (
          <>
            <Component position="bottom-center" closeButton duration={Infinity} offset={16} mobileOffset={16} />
            <div className="flex w-full justify-center" style={{ paddingBottom: "min(7rem, 45dvh)" }}>
              <button type="button" className="${trigger}" onClick={show}>Show notification</button>
            </div>
          </>
        );
      }
    `,
    render: `<GoopToastPreview Component={Component} />`,
  },
};
