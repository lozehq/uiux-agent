import type { ReactPreviewFixture } from './preview-fixtures.js';

export const localThreadSetup = `
  import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useAuiState, useLocalRuntime } from "@assistant-ui/react";
  const previewAdapter = {
    async run() { return { content: [{ type: "text", text: "The preview response is ready." }] }; },
  };
  const previewMessages = [
    { id: "request", role: "user", content: "Review the new navigation." },
    { id: "review", role: "assistant", content: "The order and current state are clear.", metadata: {
      timing: { streamStartTime: 1795100000000, firstTokenTime: 180, totalStreamTime: 1400, totalChunks: 12, toolCallCount: 0 },
    } },
    { id: "request-compact", role: "user", content: "Now check the compact layout." },
    { id: "review-compact", role: "assistant", content: "The menu stays visible at narrow widths.", metadata: {
      timing: { streamStartTime: 1795100008000, firstTokenTime: 210, totalStreamTime: 1100, totalChunks: 9, toolCallCount: 0 },
    } },
  ];
  function LocalThread({ children, messages = previewMessages, adapters }) {
    const runtime = useLocalRuntime(previewAdapter, { initialMessages: messages, adapters });
    return <AssistantRuntimeProvider runtime={runtime}><ThreadPrimitive.Root>{children}</ThreadPrimitive.Root></AssistantRuntimeProvider>;
  }
  function PreviewMessage() {
    const id = useAuiState(s => s.message.id);
    return <MessagePrimitive.Root data-message-id={id} className="rounded-lg bg-muted p-3 text-sm"><MessagePrimitive.Parts /></MessagePrimitive.Root>;
  }
`;

const contextDisplayFixture: ReactPreviewFixture = {
  exportName: "ContextDisplayRing",
  props: { modelContextWindow: 16000, usage: { totalTokens: 8400, inputTokens: 7200, outputTokens: 1200 } },
};

export const aiPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "assistant-ui/context-display": contextDisplayFixture,
  "assistant-ui/elements-context-display": contextDisplayFixture,
  "assistant-ui/conversation-map": {
    exportName: "ConversationMapAui",
    setup: localThreadSetup,
    render: `<div className="relative w-full max-w-sm rounded-lg border p-3 pl-10"><LocalThread>
      <ThreadPrimitive.Viewport className="flex h-40 flex-col gap-2 overflow-y-auto">
        <ThreadPrimitive.Messages components={{ UserMessage: PreviewMessage, AssistantMessage: PreviewMessage }} />
      </ThreadPrimitive.Viewport>
      <Component {...props} />
    </LocalThread></div>`,
  },
  "assistant-ui/voice-conversation": {
    exportName: "VoiceConversation",
    setup: localThreadSetup + `
      import { createVoiceSession, useVoiceControls, useVoiceState } from "@assistant-ui/react";
      const sampleVoice = {
        voice: { connect: (options) => createVoiceSession(options, async (session) => {
          await Promise.resolve();
          if (session.isDisposed()) return { disconnect() {}, mute() {}, unmute() {} };
          session.setStatus({ type: "running" });
          session.emitVolume(0.25);
          const transcript = setTimeout(() => session.emitTranscript({ role: "user", text: "Can we review the navigation?", isFinal: true }), 160);
          return {
            disconnect() { clearTimeout(transcript); },
            mute() { session.emitVolume(0); },
            unmute() { session.emitVolume(0.25); },
          };
        }) },
      };
      function LocalVoiceSample({ children }) {
        const voice = useVoiceState();
        const { connect, disconnect } = useVoiceControls();
        React.useEffect(() => {
          connect();
          return disconnect;
        }, [connect, disconnect]);
        return <div className="flex flex-col items-center gap-3">
          <p className="text-xs text-muted-foreground">Sample session · no microphone</p>
          {voice?.status.type === "ended" ? <button type="button" className="rounded-md border px-3 py-1.5 text-sm" onClick={connect}>Restart sample</button> : children}
        </div>;
      }
    `,
    render: `<LocalThread messages={[]} adapters={sampleVoice}><LocalVoiceSample><Component {...props} /></LocalVoiceSample></LocalThread>`,
  },
  "assistant-ui/message-timing": {
    exportName: "MessageTiming",
    setup: localThreadSetup + `
      function TimingMessage() { return <MessagePrimitive.Root><TargetMod.MessageTiming /></MessagePrimitive.Root>; }
    `,
    render: `<LocalThread messages={[previewMessages[1]]}>
      <ThreadPrimitive.Messages components={{ AssistantMessage: TimingMessage }} />
    </LocalThread>`,
  },
  "assistant-ui/agent-status": {
    exportName: "AgentStatus",
    setup: localThreadSetup + `
      const taskMessages = [previewMessages[0], {
        id: "review-task", role: "assistant", status: { type: "requires-action", reason: "tool-calls" },
        content: [{ type: "tool-call", toolCallId: "check-layout", toolName: "checkLayout", args: { title: "Review layout" }, argsText: '{"title":"Review layout"}', messages: [] }],
      }];
    `,
    render: `<LocalThread messages={taskMessages}><Component {...props} /></LocalThread>`,
  },
  'assistant-ui/elements-code-diff': {
    exportName: 'CodeDiff',
    props: {
      filename: 'format-count.ts',
      additions: 1,
      deletions: 1,
      cycle: 0,
      lines: [
        { kind: 'context', text: 'export function formatCount(count: number) {' },
        { kind: 'removed', text: '  return String(count);' },
        { kind: 'added', text: "  return count.toLocaleString('en-US');" },
        { kind: 'context', text: '}' },
      ],
    },
  },
  'assistant-ui/elements-code-runner': {
    exportName: 'CodeRunner',
    props: {
      language: 'JavaScript',
      code: 'const counts = [12, 8, 4];\nconsole.log(counts.reduce((a, b) => a + b, 0));',
      state: 'ok',
      output: ['24'],
    },
  },
  'assistant-ui/elements-agent-card': {
    exportName: 'AgentCard',
    props: {
      name: 'Release assistant',
      description: 'Drafts release notes from changes grouped by feature.',
      provider: 'Local workspace',
      version: '1.2',
      model: 'Local model',
      endpoint: '/agents/releases',
      skills: [
        { name: 'Group changes', description: 'Collect related commits.' },
        { name: 'Draft notes', description: 'Summarize user-facing changes.' },
      ],
      connected: false,
    },
    setup: `function AgentPreview({ Component, props }) {
      const [connected, setConnected] = React.useState(props.connected);
      return <Component {...props} connected={connected} onConnect={() => setConnected(true)} />;
    }`,
    render: '<AgentPreview key={String(props.connected)} Component={Component} props={props} />',
  },
  'assistant-ui/elements-message-attachment': {
    exportName: 'MessageAttachments',
    props: {
      attachments: [
        { id: 'brief', name: 'Release brief.pdf', kind: 'document', size: '84 KB', pages: 3 },
        { id: 'counts', name: 'Signups.csv', kind: 'file', size: '2 KB' },
      ],
    },
  },
  'assistant-ui/elements-shared-conversation': {
    exportName: 'SharedConversation',
    props: {
      title: 'Release notes for 1.2',
      sharedBy: 'Release team',
      sharedAt: 'Aug 12',
      turns: [
        { id: 'question', role: 'user', text: 'Which change should lead the release notes?' },
        { id: 'answer', role: 'assistant', text: 'Lead with offline search. Readers can now find saved notes without a connection.' },
      ],
    },
  },
  'assistant-ui/elements-terminal-block': {
    exportName: 'TerminalBlock',
    props: {
      command: 'npm run check',
      lines: ['Checking types…', 'No type errors found.'],
      visibleCount: 2,
      done: true,
    },
  },
  'assistant-ui/elements-message-timing': {
    exportName: 'MessageTiming',
    props: {
      stats: [
        { label: 'First token', value: '180 ms' },
        { label: 'Total time', value: '1.4 s' },
        { label: 'Throughput', value: '42 tokens/s' },
      ],
    },
  },
  'assistant-ui/elements-voice-conversation': {
    exportName: 'VoiceConversation',
    props: {
      mode: 'speaking',
      amplitude: 0.65,
      transcript: [
        { id: 'request', role: 'user', text: 'Read the next item.' },
        { id: 'reply', role: 'assistant', text: 'Review the draft release notes.' },
      ],
    },
  },
  'assistant-ui/elements-message-queue': {
    exportName: 'MessageQueue',
    props: {
      running: 'Review the latest changes',
      queued: [
        { id: 'draft', text: 'Draft the release notes' },
        { id: 'summary', text: 'Summarize the breaking changes' },
      ],
    },
  },
  'assistant-ui/elements-conversation-search': {
    exportName: 'ConversationSearch',
    props: {
      query: 'release',
      activeIndex: 0,
      hits: [
        { id: 'draft', before: 'Draft the ', match: 'release', after: ' notes.', position: 15 },
        { id: 'review', before: 'The ', match: 'release', after: ' is ready for review.', position: 70 },
      ],
    },
    setup: `function SearchPreview({ Component, props }) {
      const [query, setQuery] = React.useState(props.query);
      const [index, setIndex] = React.useState(props.activeIndex);
      const hits = query ? props.hits.flatMap((hit) => {
        const text = hit.before + hit.match + hit.after;
        const start = text.toLowerCase().indexOf(query.toLowerCase());
        if (start < 0) return [];
        const end = start + query.length;
        return [{ ...hit, before: text.slice(0, start), match: text.slice(start, end), after: text.slice(end) }];
      }) : [];
      return <Component {...props} query={query} hits={hits} activeIndex={index}
        onQueryChange={(value) => { setQuery(value); setIndex(0); }}
        onStep={hits.length ? (delta) => setIndex((current) =>
          (Math.min(Math.max(current, 0), hits.length - 1) + delta + hits.length) % hits.length
        ) : undefined} />;
    }`,
    render: '<SearchPreview key={JSON.stringify([props.query, props.activeIndex])} Component={Component} props={props} />',
  },
  'assistant-ui/elements-context-breakdown': {
    exportName: 'ContextBreakdown',
    props: {
      limit: 16000,
      segments: [
        { label: 'Instructions', tokens: 1200, tint: 'bg-violet-500' },
        { label: 'Conversation', tokens: 5400, tint: 'bg-blue-500' },
        { label: 'Attachments', tokens: 1800, tint: 'bg-amber-500' },
      ],
    },
  },
  'assistant-ui/elements-conversation-map': {
    exportName: 'ConversationMap',
    props: {
      entries: [
        { id: 'plan', title: 'Scope the release', preview: 'Which changes belong in this release?' },
        { id: 'draft', title: 'Draft the notes', preview: 'Start with the offline search update.' },
        { id: 'review', title: 'Review the draft', preview: 'Check the migration steps before publishing.' },
      ],
    },
    setup: `function MapPreview({ Component, props }) {
      const [activeId, setActiveId] = React.useState(props.activeId ?? props.entries[0].id);
      return <div style={{ height: 120 }}><Component {...props} activeId={activeId} onSelect={setActiveId} /></div>;
    }`,
    render: '<MapPreview key={props.activeId} Component={Component} props={props} />',
  },
  'tuffui/code-block': {
    exportName: 'CodeBlock',
    props: {
      data: {
        filename: 'format-count.ts',
        language: 'ts',
        code: "export function formatCount(count: number) {\n  return count.toLocaleString('en-US');\n}",
      },
    },
  },
  'tuffui/streaming-message': {
    exportName: 'StreamingMessage',
    props: {
      data: { status: 'done', content: 'The draft is ready for review.\n\nOffline search is listed first, followed by the migration steps.' },
    },
  },
  'tuffui/agent-question': {
    exportName: 'AgentQuestion',
    props: {
      data: {
        question: 'Who will read these release notes?',
        options: [
          { id: 'customers', label: 'Customers', description: 'Explain what changed in the product.' },
          { id: 'developers', label: 'Developers', description: 'Include API changes and migration steps.' },
        ],
      },
    },
  },
  'tuffui/artifact-panel': {
    exportName: 'ArtifactPanel',
    props: {
      data: {
        title: 'Release announcement',
        kind: 'Markdown',
        versions: [
          { id: 'draft', label: 'v1', createdAt: '2025-08-12T09:00:00Z', note: 'First draft', preview: 'Offline search is ready.', source: '# Offline search is ready.' },
          { id: 'review', label: 'v2', createdAt: '2025-08-12T09:15:00Z', note: 'Clarified the benefit', preview: 'Search saved notes while offline.', source: '# Search saved notes while offline.' },
        ],
      },
    },
  },
  'tuffui/message-branches': {
    exportName: 'MessageBranches',
    props: {
      data: {
        versions: [
          { id: 'original', kind: 'original', content: 'Search now works offline.' },
          { id: 'revised', kind: 'regenerated', content: 'Find your saved notes even without an internet connection.' },
        ],
      },
    },
  },
  'tuffui/attachment-preview': {
    exportName: 'AttachmentPreview',
    props: {
      data: [
        { id: 'brief', name: 'Release brief.pdf', type: 'application/pdf', size: 86016 },
        { id: 'notes', name: 'Changelog.md', type: 'text/markdown', size: 3072 },
      ],
    },
  },
  'tuffui/context-window-meter': {
    exportName: 'ContextWindowMeter',
    props: {
      data: {
        limit: 16000,
        segments: [
          { id: 'instructions', label: 'Instructions', tokens: 1200 },
          { id: 'history', label: 'Conversation', tokens: 5400 },
          { id: 'files', label: 'Attachments', tokens: 1800 },
        ],
      },
    },
  },
  'tuffui/message-log': {
    exportName: 'MessageLog',
    props: {
      events: [
        {
          id: 'draft', type: 'draft.created', endpoint: 'release-log', at: '2025-08-12T09:00:12Z',
          attempts: [{ status: 'delivered', code: 200, at: '2025-08-12T09:00:12Z', ms: 38 }],
        },
        {
          id: 'review', type: 'review.requested', endpoint: 'review-queue', at: '2025-08-12T09:01:34Z',
          attempts: [{ status: 'failed', code: 503, at: '2025-08-12T09:01:34Z', ms: 91 }],
        },
      ],
      buckets: [
        { at: '2025-08-12T09:00:00Z', delivered: 1, failed: 0 },
        { at: '2025-08-12T09:01:00Z', delivered: 0, failed: 1 },
      ],
    },
  },
  'tuffui/checkpoint-timeline': {
    exportName: 'CheckpointTimeline',
    props: {
      data: [
        { id: 'layout', label: 'Lay out the search panel', at: '14:02', files: [{ path: 'SearchPanel.tsx', additions: 18, deletions: 0 }] },
        { id: 'filter', label: 'Add a query filter', at: '14:06', files: [{ path: 'filter.ts', additions: 11, deletions: 2 }] },
        { id: 'keyboard', label: 'Add keyboard navigation', at: '14:09', files: [{ path: 'SearchPanel.tsx', additions: 8, deletions: 3 }] },
      ],
    },
    setup: `function CheckpointExample({ Component, props }) {
      const [data, setData] = React.useState(props.data);
      return <Component {...props} data={data} onRestore={(checkpoint) => {
        const index = data.findIndex(({ id }) => id === checkpoint.id);
        if (index >= 0) setData(data.slice(0, index + 1));
      }} />;
    }`,
    render: `<CheckpointExample Component={Component} props={props} />`,
  },
  'tuffui/file-changes': {
    exportName: 'FileChanges',
    props: {
      view: 'stacked',
      data: [
        { id: 'filter', path: 'filter.ts', status: 'modified', hunks: [
          { id: 'normalize', oldStart: 8, newStart: 8, lines: [
            { type: 'remove', text: 'const query = input;' },
            { type: 'add', text: 'const query = input.trim().toLowerCase();' },
            { type: 'context', text: 'return index.search(query);' },
          ] },
        ] },
        { id: 'notes', path: 'Notes.md', status: 'added', hunks: [
          { id: 'search-note', oldStart: 0, newStart: 1, lines: [
            { type: 'add', text: 'Search now ignores case and surrounding spaces.' },
          ] },
        ] },
      ],
    },
    render: `<Component {...props} onApply={() => {}} />`,
  },
  'tuffui/terminal-output': {
    exportName: 'TerminalOutput',
    props: {
      data: {
        command: 'npm run check',
        status: 'success',
        lines: [{ text: 'Checking types…', stream: 'info' }, { text: 'No type errors found.' }],
        exitCode: 0,
        durationMs: 820,
      },
    },
  },
};
