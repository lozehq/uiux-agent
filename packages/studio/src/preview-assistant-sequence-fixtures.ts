import type { ReactPreviewFixture } from "./preview-fixtures.js";

/** Local contract data for standalone Assistant UI Elements, not a backend run. */
export const assistantSequenceFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "assistant-ui/elements-agent-handoff": {
    exportName: "AgentHandoff",
    props: {
      from: "Design assistant",
      to: "Accessibility reviewer",
      reason: "Check keyboard navigation in the search panel.",
      carried: ["Page layout", "Focus order", "Review notes"],
      settled: true,
    },
  },
  "assistant-ui/elements-chart": {
    exportName: "Chart",
    props: {
      label: "Sample weekly reviews",
      value: "48",
      delta: "+20%",
      points: [18, 25, 22, 30, 28, 35, 32, 40, 38, 45, 42, 48],
      visibleCount: 12,
      variant: "area",
    },
  },
  "assistant-ui/elements-flow-graph": {
    exportName: "FlowGraph",
    props: {
      nodes: [
        { id: "input", label: "Read", column: 0, row: 0, state: "done" },
        { id: "review", label: "Review", column: 1, row: 0, state: "done" },
        { id: "layout", label: "Layout", column: 2, row: 0, state: "active" },
        { id: "copy", label: "Copy", column: 2, row: 1, state: "pending" },
      ],
      edges: [
        { from: "input", to: "review" },
        { from: "review", to: "layout" },
        { from: "review", to: "copy" },
      ],
      visibleCount: 4,
    },
  },
  "assistant-ui/elements-guardrail-notice": {
    exportName: "GuardrailNotice",
    props: {
      title: "Publishing needs review",
      explanation: "This sample workspace allows drafts but does not publish changes.",
      policy: "Preview workspace",
      alternatives: ["Save a draft", "Review changes", "View guidelines"],
    },
    setup: `function NoticePreview({ Component, props }) {
      const [choice, setChoice] = React.useState("");
      return <div className="w-full max-w-md">
        <Component {...props} onPick={setChoice} />
        {choice && <p role="status" className="mt-2 text-sm text-muted-foreground">Selected: {choice}</p>}
      </div>;
    }`,
    render: "<NoticePreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-job-progress": {
    exportName: "JobProgress",
    props: {
      title: "Sample layout review",
      stages: [
        { name: "Read", weight: 20, description: "Collect page sections" },
        { name: "Review", weight: 50, description: "Check responsive layouts" },
        { name: "Summarize", weight: 30, description: "Prepare review notes" },
      ],
      stageIndex: 1,
      stageProgress: 0.6,
      elapsedMs: 12000,
      eta: "8s",
    },
  },
  "assistant-ui/elements-retrieval-chunks": {
    exportName: "RetrievalChunks",
    props: {
      query: "Keyboard navigation",
      chunks: [
        { id: "focus", source: "Design guide", locator: "Section 2", score: 0.96, text: "The focus indicator must remain visible when users navigate with a keyboard." },
        { id: "order", source: "Interaction notes", locator: "Section 4", score: 0.89, text: "Keep the focus order consistent with the visual reading order." },
        { id: "escape", source: "Dialog guide", locator: "Section 5", score: 0.82, text: "Closing a dialog returns focus to the original trigger." },
      ],
      visibleCount: 3,
      searching: false,
    },
  },
  "assistant-ui/elements-spec-sheet": {
    exportName: "SpecSheet",
    props: {
      title: "Search panel",
      subtitle: "Sample component specifications",
      rows: [
        { label: "Layout", value: "Responsive" },
        { label: "Minimum width", value: "320 px" },
        { label: "Navigation", value: "Keyboard and pointer" },
        { label: "Theme", value: "Light and dark", emphasis: true },
      ],
      visibleCount: 4,
    },
  },
  "assistant-ui/elements-timeline": {
    exportName: "Timeline",
    props: {
      events: [
        { id: "start", when: "past", time: "09:00", title: "Brief received", detail: "Search panel redesign" },
        { id: "review", when: "now", time: "09:15", title: "Layout review", detail: "Check the compact viewport" },
        { id: "next", when: "future", time: "09:30", title: "Share review notes" },
      ],
      visibleCount: 3,
    },
  },
  "assistant-ui/elements-trace-waterfall": {
    exportName: "TraceWaterfall",
    props: {
      totalMs: 2400,
      spans: [
        { id: "run", name: "Sample review", depth: 0, startMs: 0, durationMs: 2400, status: "completed" },
        { id: "read", name: "Read sections", depth: 1, startMs: 50, durationMs: 480, status: "completed" },
        { id: "check", name: "Check layout", depth: 1, startMs: 550, durationMs: 1250, status: "completed" },
        { id: "notes", name: "Write notes", depth: 1, startMs: 1820, durationMs: 550, status: "completed" },
      ],
      visibleCount: 4,
    },
  },
  "assistant-ui/elements-web-search": {
    exportName: "WebSearch",
    // The native result rows extend 10px beyond the component on both sides.
    render: `<div className="w-full min-w-0 max-w-sm px-3 py-2"><Component {...props} /></div>`,
    props: {
      query: "Accessible search components",
      results: [
        { title: "Keyboard interface practices", domain: "w3.org" },
        { title: "Focus management", domain: "developer.mozilla.org" },
        { title: "Accessible form controls", domain: "web.dev" },
      ],
      visibleResults: 3,
      searching: false,
      cycle: 0,
    },
  },
};
