import type { ReactPreviewFixture } from "./preview-fixtures.js";

/** Native contract samples for Studio only: no model requests or task execution. */
export const nativeAiPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "tuffui/ai-chat": {
    exportName: "AIChat",
    props: {
      data: {
        conversations: [{ id: "sample-chat", title: "Review the page layout", updatedAt: "2026-01-01T10:01:00.000Z" }],
        activeId: "sample-chat",
        title: "Review the page layout",
        model: "Sample model",
        messages: [
          { id: "sample-request", role: "user", content: "Sample request: review the navigation and page layout.", at: "2026-01-01T10:00:00.000Z" },
          { id: "sample-answer", role: "assistant", content: "This sample conversation shows the native chat layout. No model is connected and no task has been executed.", at: "2026-01-01T10:01:00.000Z" },
        ],
        starters: [],
        context: {
          limit: 8192,
          segments: [
            { id: "instructions", label: "Sample instructions", tokens: 128 },
            { id: "messages", label: "Sample messages", tokens: 256 },
          ],
        },
        user: { name: "Sample user" },
      },
    },
    // AIChat fills its parent's height; an intrinsic-height stage collapses its thread.
    render: `<section className="w-full min-w-0" style={{ maxWidth: 1200 }}>
      <p className="mb-3 text-xs text-muted-foreground">Sample preview · no model connection or task execution</p>
      <div style={{ height: "min(760px, 78dvh)", minHeight: 360 }}><Component {...props} /></div>
    </section>`,
  },
  "tuffui/model-picker": {
    exportName: "ModelPicker",
    props: {
      models: [
        { id: "sample-fast", name: "Sample Fast", provider: "Sample Lab", speed: 120, price: { input: 1, output: 3 }, context: 32000, capabilities: ["tools"] },
        { id: "sample-balanced", name: "Sample Balanced", provider: "Sample Lab", speed: 80, price: { input: 2, output: 6 }, context: 128000, capabilities: ["vision", "tools", "reasoning"] },
        { id: "sample-reasoning", name: "Sample Reasoning", provider: "Sample Research", speed: 40, price: { input: 3, output: 9 }, context: 200000, capabilities: ["tools", "reasoning"] },
      ],
      defaultValue: "sample-balanced",
      usage: { input: 5120, output: 1024 },
      side: "bottom",
    },
    // Keep space for the native popover; controlled values are deliberately not supplied.
    render: `<section className="w-full min-w-0" style={{ maxWidth: 640 }}>
      <p className="mb-3 text-xs text-muted-foreground">Sample models · fictional prices, speeds and context limits</p>
      <div style={{ height: "min(560px, 72dvh)" }}><Component {...props} /></div>
    </section>`,
  },
  "spectrumui/task-rows": {
    exportName: "TaskRows",
    props: {
      variant: "Default",
      tasks: [
        { id: "sample-layout", title: "Review the preview layout", status: "queued", note: "Sample task: check section placement and readability. No execution has been requested." },
        { id: "sample-controls", title: "Inspect native controls", status: "queued", note: "Sample task: inspect buttons and expandable notes. No execution has been requested." },
        { id: "sample-delivery", title: "Prepare delivery checks", status: "queued", note: "Sample task: review desktop and mobile presentation. No execution has been requested." },
      ],
    },
    render: `<section className="w-full min-w-0" style={{ maxWidth: 480 }}>
      <p className="mb-3 text-xs text-muted-foreground">Sample tasks · not backend progress</p>
      <Component {...props} />
    </section>`,
  },
};
