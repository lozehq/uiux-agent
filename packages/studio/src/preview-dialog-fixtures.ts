import type { ReactPreviewFixture } from "./preview-fixtures.js";

function alertDialogFixture(cossui = false): ReactPreviewFixture {
  const actions = cossui
    ? `<TargetMod.AlertDialogClose className="rounded-md border px-4 py-2 text-sm">
         Cancel
       </TargetMod.AlertDialogClose>
       <TargetMod.AlertDialogClose className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">
         Confirm
       </TargetMod.AlertDialogClose>`
    : `<TargetMod.AlertDialogCancel>Cancel</TargetMod.AlertDialogCancel>
       <TargetMod.AlertDialogAction>Confirm</TargetMod.AlertDialogAction>`;

  return {
    exportName: "AlertDialog",
    render: `<Component defaultOpen={true}>
      <TargetMod.AlertDialogTrigger className="rounded-md border bg-background px-4 py-2 text-sm font-medium text-foreground">
        Open dialog
      </TargetMod.AlertDialogTrigger>
      <TargetMod.AlertDialogContent
        style={{ maxHeight: "calc(100dvh - 24px)", overflowY: "auto" }}
        ${cossui ? "bottomStickOnMobile={false}" : ""}
      >
        <TargetMod.AlertDialogHeader>
          <TargetMod.AlertDialogTitle>Save changes?</TargetMod.AlertDialogTitle>
          <TargetMod.AlertDialogDescription>
            Apply these changes to your workspace.
          </TargetMod.AlertDialogDescription>
        </TargetMod.AlertDialogHeader>
        <TargetMod.AlertDialogFooter>
          ${actions}
        </TargetMod.AlertDialogFooter>
      </TargetMod.AlertDialogContent>
    </Component>`,
  };
}

const instructions: ReactPreviewFixture = {
  exportName: "Instructions",
  setup: `
    function InstructionsPreview({ Component }) {
      // The sandbox blocks native form navigation. Keep the original React
      // submit handler and validation, scoped to this widget's creation form.
      function submitInstruction(event, submitter) {
        const form = submitter?.form;
        if (!form || submitter.disabled || event.defaultPrevented ||
            !form.querySelector("#instruction-title") ||
            !form.querySelector("#instruction-description")) return;
        event.preventDefault();
        if (!form.reportValidity()) return;
        form.dispatchEvent(new SubmitEvent("submit", {
          bubbles: true, cancelable: true, submitter,
        }));
      }
      function handleCreateClick(event) {
        if (event.button !== 0 || !(event.target instanceof Element)) return;
        const submitter = event.target.closest('button[type="submit"]');
        if (submitter) submitInstruction(event, submitter);
      }
      function handleCreateKey(event) {
        if (event.key !== "Enter" || event.nativeEvent.isComposing ||
            event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const input = event.target;
        if (!(input instanceof HTMLInputElement) ||
            !input.matches("#instruction-title, #instruction-description")) return;
        const submitter = input.form?.querySelector('button[type="submit"]');
        if (submitter) submitInstruction(event, submitter);
      }
      const [instructions, setInstructions] = React.useState([
        {
          id: "concise",
          title: "Be concise",
          description: "Keep responses clear and focused.",
          content: "Lead with the answer and avoid unnecessary repetition.",
        },
        {
          id: "examples",
          title: "Include examples",
          description: "Show practical examples when helpful.",
          content: "Use a short example to illustrate each unfamiliar concept.",
        },
        {
          id: "accessibility",
          title: "Check accessibility",
          description: "Consider keyboard navigation and contrast.",
          content: "Check focus order, accessible names and text contrast.",
        },
      ]);
      return (
        <Component
          instructions={instructions}
          onInstructionsChange={setInstructions}
          defaultValue={["concise"]}
        >
          <style>{\`
            [role="dialog"]:has(#instruction-title) {
              max-height: calc(100dvh - 24px);
              overflow-y: auto;
              max-width: min(28rem, calc(100vw - 24px));
            }
          \`}</style>
          <div className="flex w-full justify-center" style={{ paddingBottom: "min(10rem, 65dvh)" }}>
            <TargetMod.InstructionsTrigger className="border bg-background" />
          </div>
          <TargetMod.InstructionsContent
            side="bottom"
            align="center"
            collisionPadding={8}
            style={{ width: "min(20rem, calc(100vw - 24px))" }}
          >
            <TargetMod.InstructionsSearch />
            <TargetMod.InstructionsList
              style={{
                maxHeight: "min(16rem, max(3.5rem, calc(var(--radix-popover-content-available-height, 80dvh) - 6rem)))",
                overflowY: "auto",
              }}
            >
              <TargetMod.InstructionsEmpty />
              <TargetMod.InstructionsGroup>
                {instructions.map(instruction => (
                  <TargetMod.InstructionsItem
                    key={instruction.id}
                    instruction={instruction}
                  />
                ))}
              </TargetMod.InstructionsGroup>
            </TargetMod.InstructionsList>
            <TargetMod.InstructionsFooter>
              <TargetMod.InstructionsCreateTrigger />
            </TargetMod.InstructionsFooter>
          </TargetMod.InstructionsContent>
          <div style={{ display: "contents" }}
            onClickCapture={handleCreateClick}
            onKeyDownCapture={handleCreateKey}
          >
            <TargetMod.InstructionsCreateDialog />
          </div>
        </Component>
      );
    }
  `,
  render: `<InstructionsPreview Component={Component} />`,
};

export const dialogPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "cossui/alert-dialog": alertDialogFixture(true),
  "shadcn/alert-dialog": alertDialogFixture(),
  "shadcn-default/alert-dialog": alertDialogFixture(),
  "shadcn-new-york/alert-dialog": alertDialogFixture(),
  "watermelon/alert-dialog": alertDialogFixture(),
  "hextaui/alert-dialog": alertDialogFixture(),
  "cult-ui/ai-instructions": instructions,
};
