import type { ReactPreviewFixture } from "./preview-fixtures.js";

const choices = ["Design", "Engineering", "Marketing", "Research"];
const buttonClass = "rounded-lg border bg-background px-4 py-2 text-sm font-medium text-foreground";
const inputClass = "w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm text-foreground";

function combobox(popup: "ComboboxPopup" | "ComboboxContent"): ReactPreviewFixture {
  return {
    exportName: "Combobox",
    props: { items: choices },
    render: `<div className="w-full max-w-xs">
      <Component {...props}>
        <TargetMod.ComboboxInput aria-label="Department" placeholder="Choose a department" showClear />
        <TargetMod.${popup}>
          <TargetMod.ComboboxEmpty>No departments found</TargetMod.ComboboxEmpty>
          <TargetMod.ComboboxList>
            {(item) => (
              <TargetMod.ComboboxItem key={item} value={item}>
                {item}
              </TargetMod.ComboboxItem>
            )}
          </TargetMod.ComboboxList>
        </TargetMod.${popup}>
      </Component>
    </div>`,
  };
}

function contextMenu(popup: "ContextMenuPopup" | "ContextMenuContent"): ReactPreviewFixture {
  return {
    exportName: "ContextMenu",
    setup: `
      function ContextMenuPreview({ Component }) {
        const [action, setAction] = React.useState("Right-click here");
        return (
          <Component>
            <TargetMod.ContextMenuTrigger
              className="flex h-28 w-full max-w-xs select-none items-center justify-center rounded-xl border border-dashed bg-muted/30 text-sm"
            >
              <span aria-live="polite">{action}</span>
            </TargetMod.ContextMenuTrigger>
            <TargetMod.${popup}>
              <TargetMod.ContextMenuItem onClick={() => setAction("Copied")}>
                Copy
              </TargetMod.ContextMenuItem>
              <TargetMod.ContextMenuItem onClick={() => setAction("Duplicated")}>
                Duplicate
              </TargetMod.ContextMenuItem>
              <TargetMod.ContextMenuSeparator />
              <TargetMod.ContextMenuItem onClick={() => setAction("Right-click here")}>
                Reset
              </TargetMod.ContextMenuItem>
            </TargetMod.${popup}>
          </Component>
        );
      }
    `,
    render: `<ContextMenuPreview Component={Component} />`,
  };
}

export const baseAssemblyFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "cossui/command": {
    exportName: "Command",
    props: { items: ["New project", "Open workspace", "Project settings"] },
    render: `<div className="w-full max-w-sm overflow-hidden rounded-xl border bg-popover text-popover-foreground">
      <Component {...props}>
        <TargetMod.CommandInput aria-label="Search commands" placeholder="Search commands..." autoFocus={false} />
        <TargetMod.CommandPanel>
          <TargetMod.CommandEmpty>No matching commands</TargetMod.CommandEmpty>
          <TargetMod.CommandList>
            {(item) => (
              <TargetMod.CommandItem key={item} value={item}>
                {item}
              </TargetMod.CommandItem>
            )}
          </TargetMod.CommandList>
        </TargetMod.CommandPanel>
      </Component>
    </div>`,
  },

  "cossui/tooltip": {
    exportName: "Tooltip",
    setup: `
      function AccessibleTooltipPreview({ Component }) {
        const descriptionId = React.useId();
        const [open, setOpen] = React.useState(false);
        return (
          <TargetMod.TooltipProvider delay={0}>
            <Component open={open} onOpenChange={setOpen}>
              <TargetMod.TooltipTrigger
                className="${buttonClass}"
                aria-describedby={open ? descriptionId : undefined}
              >
                Hover for details
              </TargetMod.TooltipTrigger>
              <TargetMod.TooltipPopup id={descriptionId} role="tooltip">
                Save your current workspace
              </TargetMod.TooltipPopup>
            </Component>
          </TargetMod.TooltipProvider>
        );
      }
    `,
    render: `<AccessibleTooltipPreview Component={Component} />`,
  },

  "cossui/collapsible": {
    exportName: "Collapsible",
    render: `<Component defaultOpen className="w-full max-w-xs rounded-xl border p-3">
      <TargetMod.CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">
        Workspace settings
        <span aria-hidden="true">⌄</span>
      </TargetMod.CollapsibleTrigger>
      <TargetMod.CollapsiblePanel>
        <div className="pt-3 text-sm text-muted-foreground">
          Manage project preferences and notifications.
        </div>
      </TargetMod.CollapsiblePanel>
    </Component>`,
  },

  "cossui/autocomplete": {
    exportName: "Autocomplete",
    props: { items: choices },
    render: `<div className="w-full max-w-xs">
      <Component {...props}>
        <TargetMod.AutocompleteInput
          aria-label="Search departments"
          placeholder="Search departments..."
          showTrigger
          showClear
        />
        <TargetMod.AutocompletePopup>
          <TargetMod.AutocompleteEmpty>No departments found</TargetMod.AutocompleteEmpty>
          <TargetMod.AutocompleteList>
            {(item) => (
              <TargetMod.AutocompleteItem key={item} value={item}>
                {item}
              </TargetMod.AutocompleteItem>
            )}
          </TargetMod.AutocompleteList>
        </TargetMod.AutocompletePopup>
      </Component>
    </div>`,
  },

  "cossui/drawer": {
    exportName: "Drawer",
    render: `<Component defaultOpen>
      <TargetMod.DrawerTrigger className="${buttonClass}">Open drawer</TargetMod.DrawerTrigger>
      <TargetMod.DrawerPopup showBar style={{ maxHeight: "calc(100dvh - 12px)", overflowY: "auto" }}>
        <TargetMod.DrawerHeader className="p-4">
          <TargetMod.DrawerTitle>Workspace settings</TargetMod.DrawerTitle>
          <TargetMod.DrawerDescription>
            Review your project preferences.
          </TargetMod.DrawerDescription>
        </TargetMod.DrawerHeader>
        <TargetMod.DrawerFooter className="px-4 py-3">
          <TargetMod.DrawerClose className="${buttonClass}">Close drawer</TargetMod.DrawerClose>
        </TargetMod.DrawerFooter>
      </TargetMod.DrawerPopup>
    </Component>`,
  },

  "cossui/combobox": combobox("ComboboxPopup"),
  "hextaui/combobox": combobox("ComboboxContent"),
  "shadcn-base-luma/combobox": combobox("ComboboxContent"),

  "cossui/context-menu": contextMenu("ContextMenuPopup"),
  "hextaui/context-menu": contextMenu("ContextMenuContent"),
  "shadcn-base-mira/context-menu": contextMenu("ContextMenuContent"),

  "cossui/checkbox-group": {
    exportName: "CheckboxGroup",
    setup: `import { Checkbox } from "@/registry/default/ui/checkbox";`,
    render: `<Component defaultValue={["Design"]} aria-label="Departments" className="flex flex-col gap-3">
      {["Design", "Engineering", "Research"].map(item => (
        <label key={item} className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox value={item} />
          {item}
        </label>
      ))}
    </Component>`,
  },

  "cossui/fieldset": {
    exportName: "Fieldset",
    render: `<Component className="w-full max-w-xs space-y-3">
      <TargetMod.FieldsetLegend>Profile</TargetMod.FieldsetLegend>
      <label className="grid gap-1 text-sm">
        Display name
        <input className="${inputClass}" defaultValue="Alex Morgan" />
      </label>
      <label className="grid gap-1 text-sm">
        Department
        <input className="${inputClass}" defaultValue="Design" />
      </label>
    </Component>`,
  },

  "cossui/form": {
    exportName: "Form",
    setup: `
      function FormPreview({ Component }) {
        const [saved, setSaved] = React.useState("");
        function save(form) {
          if (!form.reportValidity()) return;
          setSaved(form.elements.namedItem("project").value.trim());
        }
        return (
          <Component
            className="grid w-full max-w-xs gap-3"
            onSubmit={event => event.preventDefault()}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing &&
                  event.target instanceof HTMLInputElement) {
                event.preventDefault();
                save(event.currentTarget);
              }
            }}
          >
            <label className="grid gap-1 text-sm">
              Project name
              <input
                name="project"
                required
                pattern=".*\\S.*"
                className="${inputClass}"
                defaultValue="Design system"
                onChange={() => setSaved("")}
              />
            </label>
            <button type="button" className="${buttonClass}" onClick={event => save(event.currentTarget.form)}>
              Save project
            </button>
            <output aria-live="polite" className="text-sm">{saved && "Saved: " + saved}</output>
          </Component>
        );
      }
    `,
    render: `<FormPreview Component={Component} />`,
  },

  "cossui/otp-field": {
    exportName: "OTPField",
    render: `<Component length={6} aria-label="Verification code" autoComplete="off">
      {Array.from({ length: 6 }, (_, index) => (
        <TargetMod.OTPFieldInput key={index} aria-label={"Digit " + (index + 1)} />
      ))}
    </Component>`,
  },

  "cossui/number-field": {
    exportName: "NumberField",
    render: `<Component defaultValue={3} min={0} max={99} className="w-full max-w-48">
      <TargetMod.NumberFieldGroup>
        <TargetMod.NumberFieldDecrement aria-label="Decrease quantity" />
        <TargetMod.NumberFieldInput aria-label="Quantity" />
        <TargetMod.NumberFieldIncrement aria-label="Increase quantity" />
      </TargetMod.NumberFieldGroup>
    </Component>`,
  },

  "cossui/radio-group": {
    exportName: "RadioGroup",
    render: `<Component defaultValue="Design" aria-label="Department" className="flex flex-col gap-3">
      {["Design", "Engineering", "Research"].map(item => (
        <label key={item} className="flex cursor-pointer items-center gap-2 text-sm">
          <TargetMod.Radio value={item} />
          {item}
        </label>
      ))}
    </Component>`,
  },
};
