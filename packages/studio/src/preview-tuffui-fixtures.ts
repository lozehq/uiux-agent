import type { ReactPreviewFixture } from "./preview-fixtures.js";

// Deterministic, local inputs for the original TUFFUI exports. No model or network calls.
const messages = [
  { id: "question", role: "user", content: "Could we simplify the search panel?", at: "2026-01-06T10:00:00Z" },
  { id: "answer", role: "assistant", content: "Keep the search field visible and move advanced filters into a disclosure.", at: "2026-01-06T10:01:00Z" },
];

const run = {
  name: "Sample layout review",
  elapsedMs: 2400,
  spans: [
    { id: "review", name: "Review", kind: "agent", startMs: 0, endMs: 2400, status: "ok" },
    { id: "read", parentId: "review", name: "Read layout", kind: "retrieval", startMs: 100, endMs: 600, status: "ok" },
    { id: "draft", parentId: "review", name: "Draft suggestions", kind: "llm", model: "Sample", startMs: 650, endMs: 2300, tokens: { input: 640, output: 210 }, costUsd: 0.012, status: "ok" },
  ],
};

const evals = {
  suite: "Sample navigation checks",
  cases: [
    { id: "keyboard", name: "Keyboard navigation", status: "pass", score: 1, input: "Tab", expected: "Next control", actual: "Next control" },
    { id: "contrast", name: "Text contrast", status: "improved", score: 0.96, reason: "The secondary label is now readable." },
    { id: "mobile", name: "Mobile layout", status: "fail", score: 0.62, expected: "No overflow", actual: "Clipped label", reason: "The search label needs wrapping." },
  ],
  metrics: [{ id: "quality", label: "Quality", baseline: 0.78, candidate: 0.86, better: "higher" }],
  baselinePassRate: 0.5,
};

const limits = {
  model: "Sample model",
  limits: [
    { id: "requests", label: "Requests", limit: 100, remaining: 64, resetsInMs: 45000 },
    { id: "tokens", label: "Tokens", limit: 24000, remaining: 8200, resetsInMs: 90000 },
  ],
  queued: [{ id: "next", label: "Review changes", tokens: 630 }],
};

const usage = {
  models: [{ id: "fast", name: "Sample Fast" }, { id: "plus", name: "Sample Plus" }],
  days: [12, 19, 15, 24, 18, 31, 26].map((n, i) => ({
    date: `2026-01-0${i + 1}`,
    byModel: {
      fast: { tokens: n * 120, cost: n * 0.03 },
      plus: { tokens: n * 80, cost: n * 0.06 },
    },
  })),
  previousCost: 11.5,
  budget: { limit: 25, label: "Sample budget" },
};

const screen = `<div style={{ width: "100%", minWidth: 0, height: "clamp(420px, 82dvh, 800px)" }}><Component {...props} /></div>`;
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const series = [
  { id: "review", label: "Reviews", values: [18, 28, 22, 36, 31] },
  { id: "publish", label: "Published", values: [12, 19, 18, 29, 27] },
];

export const tuffuiPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "tuffui/agent-console": {
    exportName: "AgentConsole",
    props: { data: {
      title: "Design review", environment: "Sample",
      team: [{ id: "design", name: "Design" }, { id: "audit", name: "Review" }],
      stats: [
        { id: "views", label: "Views checked", value: "24", trend: [2, 4, 6, 9, 14, 24] },
        { id: "issues", label: "Open issues", value: "3", trend: [8, 6, 4, 5, 4, 3], higherIsBetter: false },
      ],
      agents: [
        { id: "design", name: "Design", task: "Review page hierarchy", status: "done", progress: 1, elapsedMs: 18000 },
        { id: "audit", name: "Review", task: "Inspect responsive layouts", status: "waiting", progress: 0.75, elapsedMs: 26000, action: "Awaiting review" },
      ],
      run, evals, limits, usage,
      context: { limit: 8192, segments: [{ id: "page", label: "Page", tokens: 2400 }, { id: "history", label: "Conversation", tokens: 820 }] },
    } },
    render: screen,
  },
  "tuffui/agent-status": {
    exportName: "AgentStatus",
    props: { data: { label: "Sample layout review", status: "working", steps: [{ id: "read", label: "Read layout", durationMs: 1400 }] } },
    render: `<Component {...props} data={{ ...props.data, startedAt: React.useRef(Date.now() - 2400).current }} />`,
  },
  "tuffui/chart-card": {
    exportName: "ChartCard",
    props: { title: "Weekly activity", data: { labels: weekdays, series } },
  },
  "tuffui/chat-thread": {
    exportName: "ChatThread",
    props: { data: { messages }, height: "min(420px, 76dvh)" },
  },
  "tuffui/coding-agent": {
    exportName: "CodingAgent",
    props: { data: {
      title: "Simplify search", repo: "sample/search", branch: "preview", model: "Sample model",
      user: { name: "Avery" }, messages,
      files: [{ id: "search", path: "Search.tsx", status: "modified", hunks: [
        { id: "label", oldStart: 8, newStart: 8, lines: [
          { type: "remove", text: "const label = 'Search all results';" },
          { type: "add", text: "const label = 'Search';" },
        ] },
      ] }],
      terminal: { command: "npm run check", status: "success", lines: [{ text: "Sample check: no errors." }], exitCode: 0, durationMs: 830 },
      checkpoints: [{ id: "start", label: "Update search label", at: "10:01", files: [{ path: "Search.tsx", additions: 1, deletions: 1 }] }],
      preview: { url: "https://example.invalid/search", content: "Search preview · sample page" },
    } },
    render: screen,
  },
  "tuffui/confirmation-card": {
    exportName: "ConfirmationCard",
    props: { data: { title: "Sample order", items: [
      { id: "prints", label: "Art print", amount: 24, quantity: 2 },
      { id: "frame", label: "Frame", amount: 18 },
    ], fees: [{ label: "Delivery", amount: 5 }] } },
  },
  "tuffui/conversation-list": {
    exportName: "ConversationList",
    props: {
      now: "2026-01-06T12:00:00Z",
      data: [
        { id: "search", title: "Search panel", updatedAt: "2026-01-06T10:01:00Z", pinned: true },
        { id: "layout", title: "Mobile layout", updatedAt: "2026-01-06T09:00:00Z" },
        { id: "colors", title: "Theme review", updatedAt: "2026-01-05T14:00:00Z" },
      ],
    },
    setup: `function ConversationPreview({ Component, props }) {
      const [activeId, setActive] = React.useState(props.data[0].id);
      return <Component {...props} activeId={activeId} onSelect={item => setActive(item.id)} />;
    }`,
    render: `<ConversationPreview Component={Component} props={props} />`,
  },
  "tuffui/data-table": {
    exportName: "DataTable",
    props: {
      title: "Design reviews", pageSize: 3, searchable: true, selectable: true,
      columns: [{ key: "page", label: "Page" }, { key: "status", label: "Status" }, { key: "issues", label: "Issues", align: "right" }],
      data: [
        { id: "home", page: "Home", status: "Approved", issues: 0 },
        { id: "search", page: "Search", status: "Review", issues: 2 },
        { id: "settings", page: "Settings", status: "Draft", issues: 3 },
        { id: "account", page: "Account", status: "Approved", issues: 0 },
      ],
    },
  },
  "tuffui/delivery-heatmap": {
    exportName: "DeliveryHeatmap",
    props: {
      labels: ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"],
      endpoints: ["Orders", "Updates", "Receipts"].map((label, i) => ({
        id: `endpoint-${i}`, label,
        buckets: [4, 12, 28, 52, 36, 18].map((n, j) => ({
          attempts: n + i * 3, failed: i === 1 && j === 3 ? 6 : 0,
        })),
      })),
    },
  },
  "tuffui/deploy-timeline": {
    exportName: "DeployTimeline",
    props: {
      now: "2026-01-08T12:00:00Z", live: false, threshold: 0.85,
      deploys: [
        { id: "a", version: "v1.0", kind: "prompt", at: "2026-01-01T10:00:00Z", score: 0.88 },
        { id: "b", version: "v1.1", kind: "model", at: "2026-01-04T10:00:00Z", score: 0.91 },
        { id: "c", version: "v1.2", kind: "prompt", at: "2026-01-07T10:00:00Z", score: 0.95 },
      ],
    },
  },
  "tuffui/disclosure": {
    exportName: "Accordion",
    props: { items: [
      { id: "layout", title: "Layout", content: "Use a single column on narrow screens." },
      { id: "theme", title: "Theme", content: "Keep text and backgrounds on the same color scheme." },
    ] },
  },
  "tuffui/eval-race": {
    exportName: "EvalRace",
    props: {
      total: 100, perLap: 25, title: "Sample evaluation",
      racers: [
        { id: "a", label: "Atlas", scored: 82, laps: [12, 11, 13] },
        { id: "b", label: "Nova", scored: 68, laps: [14, 15] },
        { id: "c", label: "Echo", scored: 47, laps: [17] },
      ],
    },
  },
  "tuffui/eval-results": { exportName: "EvalResults", props: { data: evals } },
  "tuffui/form-card": {
    exportName: "FormCard",
    props: { data: { title: "Review request", description: "Local preview only.", fields: [
      { name: "project", type: "text", label: "Project", required: true, placeholder: "Project name" },
      { name: "email", type: "email", label: "Email", placeholder: "name@example.com" },
      { name: "notify", type: "checkbox", label: "Notify reviewers" },
    ] } },
  },
  "tuffui/hex-density": {
    exportName: "HexDensity",
    props: {
      title: "Sample response times", x: { label: "Requests" }, y: { label: "Latency (ms)" },
      points: Array.from({ length: 96 }, (_, i) => [10 + (i * 13) % 50, 30 + (i * 19) % 80 + i % 7]),
    },
  },
  "tuffui/iso-bars": {
    exportName: "IsoBars",
    props: { title: "Weekly results", labels: weekdays, back: [series[0]!], front: [series[1]!] },
  },
  "tuffui/lap-timer": {
    exportName: "LapTimer",
    props: {
      title: "Sample processing time", elapsed: 8.4, running: false,
      sectors: [
        { id: "read", label: "Read", best: 1.8, split: 2 },
        { id: "plan", label: "Plan", best: 2.6, split: 2.8 },
        { id: "render", label: "Render", best: 3.5, split: 3.6 },
      ],
    },
  },
  "tuffui/mcp-servers": {
    exportName: "McpServers",
    props: { defaultExpanded: "docs", data: [
      { id: "docs", name: "Sample docs", transport: "stdio", status: "connected", tools: [
        { name: "search_pages", enabled: true }, { name: "read_page", enabled: false },
      ] },
      { id: "design", name: "Sample design", transport: "http", status: "needs-auth", tools: [{ name: "list_tokens", enabled: false }] },
    ] },
  },
  "tuffui/mirror-strips": {
    exportName: "MirrorStrips",
    props: {
      title: "Weekly changes", columns: weekdays,
      rows: [{ id: "web", label: "Web", up: [6, 10, 8, 12, 7], down: [2, 5, 3, 4, 2] },
        { id: "mobile", label: "Mobile", up: [3, 6, 7, 4, 5], down: [1, 4, 2, 3, 1] }],
      series: { up: { label: "Added" }, down: { label: "Removed" } },
    },
  },
  "tuffui/radar-chart": {
    exportName: "RadarChart",
    props: {
      title: "Sample quality", axes: ["Clarity", "Speed", "Detail", "Accuracy", "Style"], max: 10,
      series: { id: "current", label: "Current", values: [8, 7, 9, 8, 6] },
      baseline: { label: "Baseline", values: [6, 6, 7, 5, 7] },
    },
  },
  "tuffui/range-slider": {
    exportName: "Slider",
    props: {
      label: "Price range",
      min: 0,
      max: 100,
      step: 1,
      defaultValue: [25, 75],
      marks: [0, 25, 50, 75, 100].map(value => ({ value, label: String(value) })),
    },
    render: `<div style={{ width: "100%", maxWidth: 520, padding: "32px 18px 16px" }}><Component {...props} /></div>`,
  },
  "tuffui/rate-limits": { exportName: "RateLimits", props: { data: limits } },
  "tuffui/renewal-rings": {
    exportName: "RenewalRings",
    props: { today: "2026-01-01", contracts: [
      { id: "editor", name: "Editor", endDate: "2026-02-18", noticeDays: 15, value: 240, autoRenew: true },
      { id: "design", name: "Design", endDate: "2026-03-20", noticeDays: 30, value: 360 },
      { id: "hosting", name: "Hosting", endDate: "2026-08-15", value: 120 },
    ] },
  },
  "tuffui/response-feedback": { exportName: "ResponseFeedback", props: { reasons: ["Incomplete", "Unclear", "Incorrect"] } },
  "tuffui/run-trace": { exportName: "RunTrace", props: { data: run } },
  "tuffui/slot-picker": {
    exportName: "SlotPicker",
    props: { data: {
      title: "Design review", timeZone: { label: "UTC", offset: 0 },
      slots: [
        { id: "first", day: "2026-01-06", start: "09:00", end: "09:30", suggested: true },
        { id: "second", day: "2026-01-06", start: "10:00", end: "10:30" },
        { id: "third", day: "2026-01-07", start: "09:00", end: "09:30" },
      ],
    } },
  },
  "tuffui/source-list": {
    exportName: "SourceList",
    props: { variant: "panel", data: { claims: [
      { id: "layout-claim", text: "Review the responsive layout.", sourceIds: ["layout"] },
      { id: "color-claim", text: "Check foreground and background contrast.", sourceIds: ["color"] },
    ], sources: [
      { id: "layout", title: "Sample layout guide", url: "https://example.invalid/layout", snippet: "Responsive grid patterns." },
      { id: "color", title: "Sample color guide", url: "https://example.invalid/color", snippet: "Foreground and surface colors." },
    ] } },
  },
  "tuffui/support-widget": {
    exportName: "SupportWidget",
    props: { data: { bot: { name: "Sample support" }, visitor: { name: "Avery" }, messages, mode: "bot" } },
    render: `<div style={{ width: "100%", height: "min(720px, 88dvh)" }}><Component {...props} /></div>`,
  },
  "tuffui/tab-panels": {
    exportName: "Tabs",
    props: { defaultValue: "overview" },
    render: `<Component {...props}>
      <TargetMod.TabList label="Project details">
        <TargetMod.Tab value="overview">Overview</TargetMod.Tab>
        <TargetMod.Tab value="updates">Updates</TargetMod.Tab>
      </TargetMod.TabList>
      <TargetMod.TabPanel value="overview">Search panel overview</TargetMod.TabPanel>
      <TargetMod.TabPanel value="updates">Updated keyboard navigation</TargetMod.TabPanel>
    </Component>`,
  },
  "tuffui/text-field": {
    exportName: "TextField",
    props: { label: "Project name", placeholder: "Enter a project name" },
  },
  "tuffui/tool-call-block": {
    exportName: "ToolCallBlock",
    props: { data: { id: "sample", name: "find_pages", status: "success", args: { query: "search" }, durationMs: 42, result: { matches: 3 } } },
  },
  "tuffui/tool-call-graph": {
    exportName: "ToolCallGraph",
    props: {
      agent: { label: "Sample agent" }, title: "Tool activity",
      tools: [
        { id: "list", label: "List pages", calls: 80, p50Ms: 62, errorRate: 0.025 },
        { id: "read", label: "Read page", calls: 120, p50Ms: 38, errorRate: 0 },
        { id: "search", label: "Search", calls: 50, p50Ms: 85, errorRate: 0.04 },
      ],
    },
  },
  "tuffui/usage-summary": { exportName: "UsageSummary", props: { data: usage } },
  "tuffui/voice-session": {
    exportName: "VoiceSession",
    props: {
      title: "Sample conversation", subtitle: "No microphone connected", activity: "listening",
      turns: [
        { id: "a", speaker: "user", text: "What changed in the search panel?" },
        { id: "b", speaker: "agent", text: "The advanced filters are now grouped together." },
      ],
    },
  },
};

// Preserve native table semantics and captions while keeping visually hidden
// chart summaries out of the document's scrollable overflow area.
const chartTables = new Set([
  "tuffui/chart-card", "tuffui/deploy-timeline", "tuffui/eval-race", "tuffui/radar-chart",
]);

export function tuffuiPreviewCss(id: string): string {
  if (!chartTables.has(id)) return "";
  return `#root table.sr-only {
    position: fixed;
    inset: 0 auto auto 0;
    clip-path: inset(50%);
    pointer-events: none;
  }`;
}

const tallEntries = new Set([
  "ai-chat", "background-agents", "date-field", "file-changes", "json-viewer", "message-log",
]);

export function needsTuffuiScrollStage(id: string): boolean {
  if (id === "tuffui/range-slider") return false;
  return Object.hasOwn(tuffuiPreviewFixtures, id) || (id.startsWith("tuffui/") && tallEntries.has(id.slice(7)));
}
