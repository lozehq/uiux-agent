import type { ReactPreviewFixture } from "./preview-fixtures.js";

export const assistantCollectionPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "assistant-ui/elements-background-inbox": {
    exportName: "BackgroundInbox",
    props: {
      runs: [
        { id: "notes", title: "Draft release notes", state: "ready", elapsed: "18s", summary: "Grouped six changes into three highlights." },
        { id: "links", title: "Check documentation links", state: "running", elapsed: "7s" },
      ],
    },
    setup: `function BackgroundInboxPreview({ Component, props }) {
      const [runs, setRuns] = React.useState(props.runs);
      return <Component {...props} runs={runs} onCollect={(id) => setRuns((items) => items.filter((run) => run.id !== id))} />;
    }`,
    render: "<BackgroundInboxPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-file-tree": {
    exportName: "FileTree",
    props: {
      visibleCount: 3, totalAdditions: 12, totalDeletions: 3,
      nodes: [
        { path: "search", name: "search", depth: 0, kind: "folder" },
        { path: "search/filter.ts", name: "filter.ts", depth: 1, kind: "file", additions: 4, deletions: 3 },
        { path: "search/filter.test.ts", name: "filter.test.ts", depth: 1, kind: "file", additions: 8 },
      ],
    },
  },
  "assistant-ui/elements-mcp-server-panel": {
    exportName: "McpServerPanel",
    props: {
      expandedId: "docs",
      servers: [
        { id: "docs", name: "Documentation", transport: "stdio", status: "connected", tools: ["search_docs", "read_page"] },
        { id: "issues", name: "Issue tracker", transport: "Streamable HTTP", status: "needs-auth", tools: ["list_issues"] },
      ],
    },
    setup: `function McpPanelPreview({ Component, props }) {
      const [expandedId, setExpandedId] = React.useState(props.expandedId);
      const [servers, setServers] = React.useState(props.servers);
      return <Component {...props} servers={servers} expandedId={expandedId}
        onToggle={(id) => setExpandedId((current) => current === id ? undefined : id)}
        onAuthorize={(id) => setServers((items) => items.map((server) => server.id === id ? { ...server, status: "connected" } : server))} />;
    }`,
    render: "<McpPanelPreview key={props.expandedId} Component={Component} props={props} />",
  },
  "assistant-ui/elements-memory-chips": {
    exportName: "MemoryChips",
    props: {
      chips: [
        { id: "units", text: "Use metric units", change: "existing" },
        { id: "dates", text: "Use ISO dates", change: "added" },
      ],
    },
    setup: `function MemoryChipsPreview({ Component, props }) {
      const [chips, setChips] = React.useState(props.chips);
      return <Component {...props} chips={chips} onForget={(id) => setChips((items) => items.filter((chip) => chip.id !== id))} />;
    }`,
    render: "<MemoryChipsPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-prompt-library": {
    exportName: "PromptLibrary",
    props: {
      query: "", selectedId: "summary",
      prompts: [
        { id: "summary", name: "Summarize meeting notes", body: "List the decisions and open questions from {notes}.", variables: ["notes"] },
        { id: "review", name: "Review a change", body: "Review {diff} for regressions and suggest a test.", variables: ["diff"] },
      ],
    },
    setup: `function PromptLibraryPreview({ Component, props }) {
      const [query, setQuery] = React.useState(props.query);
      const [selectedId, setSelectedId] = React.useState(props.selectedId);
      return <Component {...props} query={query} selectedId={selectedId} onQueryChange={setQuery} onSelect={setSelectedId} />;
    }`,
    render: "<PromptLibraryPreview key={JSON.stringify([props.query, props.selectedId])} Component={Component} props={props} />",
  },
  "assistant-ui/elements-research-report": {
    exportName: "ResearchReport",
    props: {
      title: "Keyboard navigation review", sourcesRead: 4,
      sections: [
        { id: "search", heading: "Search results", state: "done", sources: 3, preview: "Arrow keys move focus between matching results." },
        { id: "dialogs", heading: "Dialog focus", state: "writing", sources: 1 },
        { id: "shortcuts", heading: "Shortcut conflicts", state: "pending", sources: 0 },
      ],
    },
  },
  "assistant-ui/elements-reviewable-diff": {
    exportName: "ReviewableDiff",
    props: {
      filename: "filter.ts",
      hunks: [
        { id: "query", range: "@@ -2 +2 @@", decision: "pending", lines: [
          { kind: "removed", text: "const query = input;" },
          { kind: "added", text: "const query = input.trim();" },
        ] },
        { id: "limit", range: "@@ -8 +8 @@", decision: "pending", lines: [
          { kind: "removed", text: "return matches;" },
          { kind: "added", text: "return matches.slice(0, 20);" },
        ] },
      ],
    },
    setup: `function ReviewableDiffPreview({ Component, props }) {
      const [hunks, setHunks] = React.useState(props.hunks);
      function decide(id, decision) {
        setHunks((items) => items.map((hunk) => hunk.id === id ? { ...hunk, decision } : hunk));
      }
      return <Component {...props} hunks={hunks} onKeep={(id) => decide(id, "kept")} onDiscard={(id) => decide(id, "discarded")} />;
    }`,
    render: "<ReviewableDiffPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-tool-group": {
    exportName: "ToolGroup",
    props: {
      label: "Check search changes", open: true,
      tools: [
        { id: "read", name: "read_file", target: "search/filter.ts", state: "done", durationMs: 12 },
        { id: "test", name: "run_tests", target: "search/filter.test.ts", state: "running" },
      ],
    },
    setup: `function ToolGroupPreview({ Component, props }) {
      const [open, setOpen] = React.useState(props.open);
      return <Component {...props} open={open} onOpenChange={setOpen} />;
    }`,
    render: "<ToolGroupPreview key={String(props.open)} Component={Component} props={props} />",
  },
};
