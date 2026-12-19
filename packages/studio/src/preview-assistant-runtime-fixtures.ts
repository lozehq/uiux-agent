import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { aiPreviewFixtures, localThreadSetup } from "./preview-ai-fixtures.js";

const localRuntime = localThreadSetup + `
  import { Tooltip as PreviewTooltip } from "radix-ui";
  function PreviewRuntime({ children, messages = previewMessages, adapters }) {
    const runtime = useLocalRuntime(previewAdapter, { initialMessages: messages, adapters });
    return <AssistantRuntimeProvider runtime={runtime}>
      <PreviewTooltip.Provider delayDuration={0}>{children}</PreviewTooltip.Provider>
    </AssistantRuntimeProvider>;
  }
`;

const threadStage = `<div style={{width:"100%", minWidth:0, height:"clamp(360px, 82dvh, 760px)"}}>
  <PreviewRuntime><Component {...props} /></PreviewRuntime>
</div>`;

const markdownSetup = localRuntime + `
  function SampleMarkdownMessage() {
    return <MessagePrimitive.Root className="w-full min-w-0">
      <MessagePrimitive.Parts components={{ Text: TargetMod.MarkdownText }} />
    </MessagePrimitive.Root>;
  }
`;

const sampleAttachment = {
  id: "sample-notes",
  type: "document",
  name: "Review-notes.txt",
  contentType: "text/plain",
  status: { type: "complete" },
  content: [{ type: "text", text: "Sample notes for the navigation review." }],
};

export const assistantRuntimePreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "assistant-ui/task-card": {
    entryFile: "task-card.aui.tsx",
    exportName: "TaskCard",
    props: {
      part: {
        type: "tool-call",
        toolCallId: "preview-layout-review",
        toolName: "reviewLayout",
        args: { title: "Review navigation", agent: "Design QA" },
        argsText: JSON.stringify({ title: "Review navigation", agent: "Design QA" }),
        status: { type: "complete" },
        timing: { startedAt: 1795100000000, completedAt: 1795100002400 },
        result: "Navigation labels and keyboard focus reviewed.",
        messages: [
          { id: "task-request", role: "user", content: [
            { type: "text", text: "Check the navigation on compact screens." },
          ] },
          { id: "task-response", role: "assistant", content: [
            { type: "text", text: "The **search field** stays visible and all actions have labels." },
          ] },
        ],
      },
    },
    setup: localRuntime + `
      import { fromThreadMessageLike } from "@assistant-ui/react";
      function PreviewTask({ Component, part }) {
        const messages = React.useMemo(() => part.messages.map(message =>
          fromThreadMessageLike(message, message.id, { type: "complete", reason: "stop" })
        ), [part.messages]);
        return <PreviewRuntime>
          <Component part={{ ...part, messages }} />
        </PreviewRuntime>;
      }
    `,
    render: `<div className="mx-auto w-full min-w-0 max-w-sm p-3">
      <PreviewTask Component={Component} part={props.part} />
    </div>`,
  },
  "assistant-ui/thread": {
    exportName: "Thread",
    props: { autoFocus: false },
    setup: localRuntime,
    render: threadStage,
  },
  "assistant-ui/thread-list": {
    exportName: "ThreadList",
    setup: localRuntime,
    render: `<div className="w-full max-w-sm p-3">
      <PreviewRuntime><Component {...props} /></PreviewRuntime>
    </div>`,
  },
  "assistant-ui/assistant-sidebar": {
    exportName: "AssistantSidebar",
    setup: localRuntime,
    render: `<div style={{width:"100%", minWidth:0, height:"clamp(380px, 82dvh, 760px)"}}>
      <PreviewRuntime>
        <Component {...props}>
          <div className="h-full overflow-auto p-4 text-sm">
            <h2 className="font-medium">Sample workspace</h2>
            <p className="mt-2 text-muted-foreground">Review the navigation with the assistant.</p>
          </div>
        </Component>
      </PreviewRuntime>
    </div>`,
  },
  "assistant-ui/attachment": {
    exportName: "UserMessageAttachments",
    props: { attachment: sampleAttachment },
    setup: localRuntime + `
      function AttachmentMessage() {
        return <MessagePrimitive.Root>
          <TargetMod.UserMessageAttachments />
        </MessagePrimitive.Root>;
      }
    `,
    render: `<div className="w-full max-w-xs p-4">
      <LocalThread messages={[{id:"file", role:"user", content:"Review the attached notes.", attachments:[props.attachment]}]}>
        <ThreadPrimitive.Messages components={{UserMessage: AttachmentMessage}} />
      </LocalThread>
    </div>`,
  },
  "assistant-ui/markdown-text": {
    exportName: "MarkdownText",
    setup: markdownSetup,
    props: { text: "## Navigation review\n\nThe **search panel** supports keyboard navigation.\n\n- Visible focus indicators\n- Clear labels\n- Responsive layout" },
    render: `<div className="w-full max-w-xl p-4">
      <LocalThread messages={[{id:"markdown",role:"assistant",content:props.text}]}>
        <ThreadPrimitive.Messages components={{AssistantMessage: SampleMarkdownMessage}} />
      </LocalThread>
    </div>`,
  },
  "assistant-ui/quote": {
    exportName: "QuoteBlock",
    props: { text: "Keep the search field visible on smaller screens." },
    setup: localRuntime,
    render: `<div className="w-full max-w-md p-4">
      <LocalThread><Component {...props} /></LocalThread>
    </div>`,
  },
  "assistant-ui/reasoning": {
    exportName: "Reasoning",
    setup: localRuntime + `
      function SampleReasoningMessage() {
        return <MessagePrimitive.Root>
          <TargetMod.ReasoningRoot defaultOpen={true}>
            <TargetMod.ReasoningTrigger active={false} />
            <TargetMod.ReasoningContent>
              <TargetMod.ReasoningText>
                <MessagePrimitive.Parts components={{Reasoning: TargetMod.Reasoning}} />
              </TargetMod.ReasoningText>
            </TargetMod.ReasoningContent>
          </TargetMod.ReasoningRoot>
        </MessagePrimitive.Root>;
      }
    `,
    render: `<div className="w-full max-w-xl p-3">
      <LocalThread messages={[{id:"sample-status",role:"assistant",content:[{type:"reasoning",text:"Sample review notes: navigation labels and mobile spacing."}]}]}>
        <ThreadPrimitive.Viewport className="max-h-80 overflow-y-auto">
          <ThreadPrimitive.Messages components={{AssistantMessage: SampleReasoningMessage}} />
        </ThreadPrimitive.Viewport>
      </LocalThread>
    </div>`,
  },
  "assistant-ui/follow-up-suggestions": {
    exportName: "ThreadFollowupSuggestions",
    setup: localRuntime + `
      const previewSuggestions = {
        suggestion: {
          key: "local-preview-suggestions",
          async generate() {
            return [
              {prompt:"Review mobile spacing"},
              {prompt:"Check keyboard focus"},
              {prompt:"Summarize the changes"},
            ];
          },
        },
      };
      function SuggestionPreview({ Component, props }) {
        // Attach the suggestion adapter only after the initial local thread
        // has a settled assistant message. No backend request is necessary.
        const [ready, setReady] = React.useState(false);
        const runtime = useLocalRuntime(previewAdapter, {
          initialMessages: previewMessages,
          adapters: ready ? previewSuggestions : undefined,
        });
        React.useEffect(() => {
          const check = () => {
            const state = runtime.thread.getState();
            if (!state.isRunning && state.messages.at(-1)?.role === "assistant") {
              setReady(true);
            }
          };
          const unsubscribe = runtime.thread.subscribe(check);
          check();
          return unsubscribe;
        }, [runtime]);
        return <AssistantRuntimeProvider runtime={runtime}>
          <ThreadPrimitive.Root className="w-full min-w-0">
            <Component {...props} />
          </ThreadPrimitive.Root>
        </AssistantRuntimeProvider>;
      }
    `,
    render: `<div className="w-full min-w-0 max-w-xl p-3" onFocusCapture={event => {
      const button = event.target.closest(".aui-thread-followup-suggestion");
      const row = button?.closest(".aui-thread-followup-suggestions");
      if (!row || row.scrollWidth <= row.clientWidth) return;
      const item = button.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      if (item.left < bounds.left + 32 || item.right > bounds.right - 32) {
        row.scrollBy({ left: item.left + item.width / 2 - bounds.left - bounds.width / 2, behavior: "instant" });
      }
    }}>
      <SuggestionPreview Component={Component} props={props} />
    </div>`,
  },
  "assistant-ui/composer-trigger-popover": {
    exportName: "ComposerTriggerPopover",
    props: { char: "@", directive: {} },
    setup: localRuntime + `
      import { ComposerPrimitive } from "@assistant-ui/react";
      const triggerItems = [
        {id:"layout",type:"document",label:"Layout guide",description:"Responsive layout notes"},
        {id:"colors",type:"document",label:"Color guide",description:"Theme and contrast"},
      ];
      const triggerAdapter = {
        categories: () => [{id:"documents",label:"Documents"}],
        categoryItems: () => triggerItems,
        search: query => triggerItems.filter(item => item.label.toLowerCase().includes(query.toLowerCase())),
      };
    `,
    render: `<div className="flex w-full max-w-md items-end p-3" style={{height:"clamp(210px, 60dvh, 360px)"}}>
      <LocalThread messages={[]}>
        <ComposerPrimitive.Root className="relative w-full">
          <ComposerPrimitive.TriggerPopoverRoot>
            <Component {...props} adapter={triggerAdapter} />
            <ComposerPrimitive.Input aria-label="Mention a document" placeholder="Type @ to browse documents" className="w-full rounded-lg border bg-background p-3 text-sm" />
          </ComposerPrimitive.TriggerPopoverRoot>
        </ComposerPrimitive.Root>
      </LocalThread>
    </div>`,
  },
  "assistant-ui/voice": {
    exportName: "VoiceControl",
    setup: aiPreviewFixtures["assistant-ui/voice-conversation"]!.setup + `
      import { Tooltip as PreviewVoiceTooltip } from "radix-ui";
    `,
    render: `<LocalThread messages={[]} adapters={sampleVoice}>
      <PreviewVoiceTooltip.Provider delayDuration={0}>
        <LocalVoiceSample>
          <TargetMod.VoiceOrb />
          <Component {...props} />
        </LocalVoiceSample>
      </PreviewVoiceTooltip.Provider>
    </LocalThread>`,
  },
  "assistant-ui/chat-b-ai-sdk-quick-start-json": {
    exportName: "Assistant",
    entryFile: "assistant.tsx",
    runInDemo: true,
    setup: `import { Tooltip as PreviewTooltip } from "radix-ui";`,
    render: `<div className="w-full min-w-0">
      <PreviewTooltip.Provider delayDuration={0}><Component {...props} /></PreviewTooltip.Provider>
    </div>`,
  },
};

/** Replace only the reviewed network transport in the Quick Start virtual file.
 * Unknown transport changes fail closed instead of issuing requests from a preview.
 */
export function adaptAssistantQuickStart(path: string, content: string): string {
  if (path !== "/vault/assistant-ui/chat-b-ai-sdk-quick-start-json/assistant.tsx") return content;
  const imports = `import { useChatRuntime, AssistantChatTransport } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";`;
  const transport = `const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    transport: new AssistantChatTransport({
      api: "/api/chat",
    }),
  });`;
  const normalized = content.replaceAll("\r\n", "\n");
  if (!normalized.includes(imports) || !normalized.includes(transport)) {
    throw new Error("Quick Start preview requires the reviewed local-only transport adapter.");
  }
  const adapted = normalized
    .replace(imports, `import { useLocalRuntime } from "@assistant-ui/react";
const sampleAdapter = {
  async run() {
    return { content: [{ type: "text", text: "Local preview response. No backend is connected." }] };
  },
};`)
    .replace(transport, "const runtime = useLocalRuntime(sampleAdapter);");
  if (adapted.includes("/api/chat") || adapted.includes("@assistant-ui/ai-sdk")) {
    throw new Error("Quick Start preview contains an unexpected transport reference.");
  }
  return adapted;
}
