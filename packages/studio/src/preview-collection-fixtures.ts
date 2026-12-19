import type { ReactPreviewFixture } from "./preview-fixtures.js";

// These screens pin the composer or handoff bar to the bottom of their own scroll area.
const screenClassName = "h-[min(38rem,80vh)]";

export const collectionPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "aceternity/multi-step-loader": {
    exportName: "MultiStepLoader",
    props: {
      loading: true,
      loadingStates: [
        { text: "Reading the photo library" },
        { text: "Building thumbnails" },
        { text: "Organizing albums" },
      ],
    },
  },
  "aceternity/placeholders-and-vanish-input": {
    exportName: "PlaceholdersAndVanishInput",
    props: { placeholders: ["Search by photographer", "Find an album by name", "Look up a location"] },
    render: `<Component {...props} onChange={() => {}} onSubmit={() => {}} />`,
  },
  "assistant-ui/elements-thread-search": {
    exportName: "ThreadSearch",
    props: {
      query: "",
      activeId: "release",
      threads: [
        { id: "release", title: "Release notes", group: "Today", preview: "Draft the offline search announcement.", pinned: true },
        { id: "navigation", title: "Navigation review", group: "Today", preview: "Check keyboard focus in the workspace menu." },
        { id: "assets", title: "Asset inventory", group: "Yesterday", preview: "Review the illustrations for the help center." },
      ],
    },
    setup: `function ThreadSearchPreview({ Component, props }) {
      const [query, setQuery] = React.useState(props.query);
      const [activeId, setActiveId] = React.useState(props.activeId);
      const [selectedId, setSelectedId] = React.useState(null);
      const selected = props.threads.find((thread) => thread.id === selectedId);
      return <div className="w-full max-w-sm space-y-2">
        <Component {...props} query={query} activeId={activeId}
          onQueryChange={setQuery} onActiveChange={setActiveId} onSelect={setSelectedId} />
        <div role="status" className="px-3 text-xs text-muted-foreground">
          {selected ? "Selected " + selected.title : ""}
        </div>
      </div>;
    }`,
    render: "<ThreadSearchPreview Component={Component} props={props} />",
  },
  "tuffui/background-agents": {
    exportName: "BackgroundAgents",
    props: {
      data: [
        { id: "index", name: "Search indexer", task: "Index the release notes", status: "running", progress: 0.62, elapsedMs: 54000, action: "Reading documents" },
        { id: "review", name: "Release reviewer", task: "Check the release summary", status: "waiting", progress: 0.8, elapsedMs: 38000, action: "Awaiting review" },
        { id: "verify", name: "Asset verifier", task: "Validate the help center assets", status: "done", progress: 1, elapsedMs: 25000, action: "Checks complete" },
      ],
    },
    setup: `function BackgroundAgentsPreview({ Component, props }) {
      const [data, setData] = React.useState(props.data);
      function updateAgent(agent, status, action) {
        setData((items) => items.map((item) => item.id === agent.id ? { ...item, status, action } : item));
      }
      return <Component {...props} data={data}
        onPause={(agent) => updateAgent(agent, "paused", "Work paused")}
        onResume={(agent) => updateAgent(agent, "running", "Work resumed")}
        onCancel={(agent) => updateAgent(agent, "cancelled", "Work cancelled")}
        onReview={(agent) => updateAgent(agent, "running", "Review complete")} />;
    }`,
    render: "<BackgroundAgentsPreview Component={Component} props={props} />",
  },
  "spectrumui/web-search": {
    exportName: "WebSearch",
    props: {
      query: "Accessible keyboard navigation",
      results: [
        { id: "aria", title: "Keyboard interface practices", domain: "w3.org", snippet: "Patterns for focus movement and keyboard shortcuts.", state: "read" },
        { id: "focus", title: "Keyboard accessibility", domain: "developer.mozilla.org", snippet: "Make controls focusable and operable by keyboard.", state: "reading" },
        { id: "order", title: "Focus order", domain: "web.dev", snippet: "Keep the tab order aligned with the reading order.", state: "idle" },
      ],
    },
  },
  "tuffui/blast-radius": {
    exportName: "BlastRadius",
    props: {
      title: "Search indexing dependencies",
      center: { label: "Release worker", initials: "RW" },
      nodes: [
        { id: "indexer", label: "Indexing service", kind: "service", affected: true, note: "Rebuilds the catalog after a release." },
        { id: "catalog", label: "Catalog database", kind: "database", parent: "indexer", affected: true, indirect: true },
        { id: "documents", label: "Document store", kind: "storage", parent: "indexer" },
        { id: "queue", label: "Release queue", kind: "queue" },
      ],
    },
  },
  "ai-elements/transcription": {
    exportName: "Transcription",
    props: {
      className: "max-w-lg",
      segments: [
        { text: "Open the release draft.", startSecond: 0, endSecond: 2.5 },
        { text: "Check the keyboard navigation notes.", startSecond: 2.5, endSecond: 5.8 },
        { text: "Add the results to the review.", startSecond: 5.8, endSecond: 8 },
      ],
    },
    setup: `function TranscriptionPreview({ Component, props }) {
      const [currentTime, setCurrentTime] = React.useState(0);
      return <Component {...props} currentTime={currentTime} onSeek={setCurrentTime}>
        {(segment, index) => <TargetMod.TranscriptionSegment key={segment.startSecond} segment={segment} index={index} />}
      </Component>;
    }`,
    render: "<TranscriptionPreview Component={Component} props={props} />",
  },
  "beui/composition-chart": {
    exportName: "CompositionChart",
    props: {
      label: "Weekly support requests by channel",
      className: "max-w-xl",
      periods: ["Sep 7", "Sep 14", "Sep 21", "Sep 28"],
      series: [
        { id: "email", name: "Email", color: "#3b82f6", values: [26, 22, 19, 17] },
        { id: "chat", name: "Chat", color: "#10b981", values: [18, 21, 24, 29] },
        { id: "phone", name: "Phone", color: "#f59e0b", values: [9, 11, 8, 10] },
      ],
    },
  },
  "beui/donut-chart": {
    exportName: "DonutChart",
    props: {
      label: "Support requests by topic",
      className: "max-w-xl",
      segments: [
        { id: "setup", name: "Setup", color: "#3b82f6", value: 72 },
        { id: "billing", name: "Billing", color: "#10b981", value: 48 },
        { id: "access", name: "Access", color: "#f59e0b", value: 30 },
      ],
    },
  },
  "devl/tag-input": {
    exportName: "TagInput",
    props: {
      label: "Issue tags",
      defaultValue: [{ value: "Design", group: "team" }],
      groups: [
        { id: "team", label: "Team", color: "violet", options: ["Design", "Engineering", "Research"] },
        { id: "priority", label: "Priority", color: "amber", options: ["This sprint", "Next sprint"] },
      ],
    },
  },
  "beui/bump-chart": {
    exportName: "BumpChart",
    props: {
      label: "Support channels ranked by ticket volume",
      periods: ["Jul", "Aug", "Sep", "Oct"],
      series: [
        { id: "email", name: "Email", ranks: [1, 1, 2, 2] },
        { id: "chat", name: "Live chat", ranks: [3, 2, 1, 1] },
        { id: "phone", name: "Phone", ranks: [2, 3, 3, 3] },
      ],
    },
  },
  "devl/deploy-pipeline": {
    exportName: "DeployPipeline",
    props: {
      commit: { message: "Fix the invoice download link", sha: "e918ab7", branch: "main" },
      stages: [
        { id: "build", name: "Build", status: "success", logs: ["Compiled 42 modules."], durationMs: 6400 },
        { id: "test", name: "Test", status: "success", logs: ["PASS billing suite (18 tests)"], durationMs: 3800 },
        { id: "publish", name: "Publish", status: "success", logs: ["Ready on staging."], durationMs: 2100 },
      ],
    },
  },
  "devl/versus-table": {
    exportName: "VersusTable",
    props: {
      title: "Compare workspace plans",
      us: { id: "team", name: "Team" },
      them: [{ id: "solo", name: "Solo" }, { id: "studio", name: "Studio" }],
      groups: [{
        name: "Collaboration",
        rows: [
          { label: "Members", values: { team: "10 seats", solo: "1 seat", studio: "50 seats" } },
          { label: "Shared library", values: { team: true, solo: false, studio: true } },
        ],
      }],
    },
  },
  "devl/billing-overview": {
    exportName: "BillingOverview",
    props: {
      plan: { name: "Team", price: 60, interval: "month", billed: "Monthly", renewsOn: "Dec 1, 2026", seatsUsed: 7, seats: 10 },
      next: {
        dueOn: "Dec 1, 2026", cycleDay: 23, cycleLength: 30,
        lines: [{ label: "Team subscription", amount: 60 }, { label: "Storage add-on", amount: 12 }],
      },
      card: { holder: "Northwind Studio", last4: "4242", expires: "08/28" },
      usage: [{ label: "Asset storage", used: 68, limit: 100, unit: "GB" }],
      invoices: [{ id: "INV-2026-11", date: "Nov 1, 2026", amount: 72, status: "paid" }],
    },
  },
  "tuffui/booking-assistant": {
    exportName: "BookingAssistant",
    props: {
      className: screenClassName,
      data: {
        title: "Team workshop", model: "Booking assistant", user: { name: "Casey Chen" },
        messages: [
          { id: "request", role: "user", at: "2026-11-23T09:00:00Z", content: "Can we book a room for six on December 3?" },
          { id: "time", role: "assistant", at: "2026-11-23T09:01:00Z", content: "The Cedar room seats six. Would you prefer the morning or the afternoon?" },
        ],
        summary: {
          title: "Workshop details",
          items: [{ id: "date", label: "Date", value: "December 3" }, { id: "guests", label: "Guests", value: "6 people" }, { id: "time", label: "Time" }],
        },
      },
    },
  },
  "tuffui/data-answer": {
    exportName: "DataAnswer",
    props: {
      className: screenClassName,
      data: {
        title: "Order volume", model: "Sales analyst", user: { name: "Casey Chen" },
        sources: [{ id: "orders", name: "Orders", detail: "Storefront · daily sync", status: "synced" }],
        saved: [{ id: "returns", title: "Which products had the most returns in October?" }],
        messages: [
          { id: "question", role: "user", at: "2026-11-23T12:00:00Z", content: "How many orders shipped in October?" },
          { id: "answer", role: "assistant", at: "2026-11-23T12:01:00Z", content: "1,240 orders shipped in October, up from 1,100 in September." },
        ],
      },
    },
  },
  "tuffui/handoff-inbox": {
    exportName: "HandoffInbox",
    props: {
      className: screenClassName,
      data: {
        team: "Order support", operator: { id: "casey", name: "Casey Chen" }, bot: { name: "Order assistant" },
        activeId: "late-delivery",
        queue: [{
          id: "late-delivery", customer: { name: "Morgan Lee" }, snippet: "My parcel is three days late.",
          reason: "Carrier investigation needed", waiting: 4,
        }],
        messages: [
          { id: "parcel", from: "customer", at: "2026-11-23T10:00:00Z", content: "My parcel is three days late." },
          { id: "lookup", from: "bot", at: "2026-11-23T10:01:00Z", content: "The tracking record has no new scans. I’ll ask our support team to contact the carrier." },
          { id: "transfer", from: "handoff", at: "2026-11-23T10:02:00Z", content: "Transferred to order support." },
        ],
        summary: { wants: "A delivery update for order NW-1042", tried: ["Checked the carrier tracking record"] },
        customer: {
          name: "Morgan Lee", plan: "Standard", since: "Customer since April 2025",
          orders: [{ id: "NW-1042", status: "In transit" }],
          orderColumns: [{ key: "id", label: "Order" }, { key: "status", label: "Status" }],
          notes: [{ id: "delivery", text: "Prefers email for delivery updates.", scope: "user" }],
        },
      },
    },
  },
};
