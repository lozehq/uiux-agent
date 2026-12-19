import type { ReactPreviewFixture } from "./preview-fixtures.js";

const buttonClass = "rounded-md border bg-background px-4 py-2 text-sm font-medium text-foreground";

const toast: ReactPreviewFixture = {
  entryFile: "toast.tsx",
  exportName: "Toast",
  setup: `
    function ClassicToastPreview({ Component }) {
      const [open, setOpen] = React.useState(true);
      return (
        <TargetMod.ToastProvider duration={Infinity}>
          <button
            type="button"
            className="${buttonClass}"
            onClick={() => setOpen(true)}
            style={{ marginTop: "min(7rem, 45dvh)" }}
          >
            Show notification
          </button>
          <Component open={open} onOpenChange={setOpen}>
            <div className="grid gap-1">
              <TargetMod.ToastTitle>Changes saved</TargetMod.ToastTitle>
              <TargetMod.ToastDescription>
                Your workspace is up to date.
              </TargetMod.ToastDescription>
            </div>
            <TargetMod.ToastClose aria-label="Dismiss notification" />
          </Component>
          <TargetMod.ToastViewport className="right-0" />
        </TargetMod.ToastProvider>
      );
    }
  `,
  render: `<ClassicToastPreview Component={Component} />`,
};

function menu(context: boolean): ReactPreviewFixture {
  const name = context ? "ContextMenu" : "DropdownMenu";
  const prompt = context ? "Right-click here" : "Open menu";
  const triggerClass = context
    ? "flex h-28 w-full max-w-xs select-none items-center justify-center rounded-xl border border-dashed text-sm"
    : buttonClass;
  return {
    exportName: name,
    setup: `
      function ClassicMenuPreview({ Component }) {
        const [action, setAction] = React.useState("${prompt}");
        return (
          <Component>
            <TargetMod.${name}Trigger
              className="${triggerClass}"
              data-preview-menu-trigger=""
            >
              <span aria-live="polite">{action}</span>
            </TargetMod.${name}Trigger>
            <TargetMod.${name}Content collisionPadding={8}>
              <TargetMod.${name}Item onSelect={() => setAction("Renamed")}>
                Rename
              </TargetMod.${name}Item>
              <TargetMod.${name}Item onSelect={() => setAction("Duplicated")}>
                Duplicate
              </TargetMod.${name}Item>
              <TargetMod.${name}Separator />
              <TargetMod.${name}Item onSelect={() => setAction("${prompt}")}>
                Reset
              </TargetMod.${name}Item>
            </TargetMod.${name}Content>
          </Component>
        );
      }
    `,
    render: `<ClassicMenuPreview Component={Component} />`,
  };
}

const classicEntries: Readonly<Record<string, ReactPreviewFixture>> = {
  toast,
  "dropdown-menu": menu(false),
  "context-menu": menu(true),
  label: {
    exportName: "Label",
    render: `<div className="grid w-full max-w-xs gap-2">
      <Component htmlFor="preview-project-name">Project name</Component>
      <input
        id="preview-project-name"
        className="w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        defaultValue="Design system"
      />
    </div>`,
  },
  collapsible: {
    exportName: "Collapsible",
    render: `<Component defaultOpen className="w-full max-w-xs rounded-xl border p-4">
      <TargetMod.CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">
        Project details
        <span aria-hidden="true">⌄</span>
      </TargetMod.CollapsibleTrigger>
      <TargetMod.CollapsibleContent>
        <p className="pt-3 text-sm text-muted-foreground">
          Review the latest design updates.
        </p>
      </TargetMod.CollapsibleContent>
    </Component>`,
  },
  "radio-group": {
    exportName: "RadioGroup",
    render: `<Component defaultValue="weekly" aria-label="Notification frequency">
      {["Daily", "Weekly", "Monthly"].map(label => (
        <label key={label} className="flex cursor-pointer items-center gap-2 text-sm">
          <TargetMod.RadioGroupItem value={label.toLowerCase()} />
          {label}
        </label>
      ))}
    </Component>`,
  },
};

const choicePoll: ReactPreviewFixture = {
  exportName: "ChoicePollRoot",
  setup: `
    function ChoicePollPreview({ Component }) {
      const [selection, setSelection] = React.useState("");
      const [hasVoted, setHasVoted] = React.useState(false);
      const votes = {
        light: 12 + Number(hasVoted && selection === "light"),
        dark: 18 + Number(hasVoted && selection === "dark"),
      };
      return (
        <Component
          className="w-full max-w-sm gap-2"
          value={selection ? [selection] : []}
          onValueChange={setSelection}
          hasVoted={hasVoted}
          showResults
          votes={votes}
        >
          <TargetMod.ChoicePollTitle className="text-base">
            Which theme do you prefer?
          </TargetMod.ChoicePollTitle>
          <TargetMod.ChoicePollOptions aria-label="Theme preference">
            {["Light", "Dark"].map(label => (
              <TargetMod.ChoicePollOption
                key={label}
                value={label.toLowerCase()}
                className="px-3 py-2"
              >
                <TargetMod.ChoicePollIndicator />
                <TargetMod.ChoicePollLabel>{label}</TargetMod.ChoicePollLabel>
                <TargetMod.ChoicePollPercentage />
              </TargetMod.ChoicePollOption>
            ))}
          </TargetMod.ChoicePollOptions>
          <TargetMod.ChoicePollFooter>
            <span aria-live="polite">{votes.light + votes.dark} votes</span>
            <button
              type="button"
              className="rounded-md border px-3 py-1.5 text-sm text-foreground disabled:opacity-50"
              disabled={!selection && !hasVoted}
              onClick={() => {
                if (hasVoted) {
                  setSelection("");
                  setHasVoted(false);
                } else if (selection) {
                  setHasVoted(true);
                }
              }}
            >
              {hasVoted ? "Reset" : "Vote"}
            </button>
          </TargetMod.ChoicePollFooter>
        </Component>
      );
    }
  `,
  render: `<ChoicePollPreview Component={Component} />`,
};

export const classicRadixFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  ...Object.fromEntries(["shadcn-default", "shadcn-new-york"].flatMap(source =>
    Object.entries(classicEntries).map(([slug, fixture]) => [`${source}/${slug}`, fixture]),
  )),
  "cult-ui/choice-poll": choicePoll,
};
