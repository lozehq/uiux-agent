import type { ReactPreviewFixture } from "./preview-fixtures.js";

// State stays in the preview iframe. No permissions are granted or requests sent.
export const assistantMapPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "assistant-ui/elements-comparison-card": {
    exportName: "ComparisonCard",
    props: {
      traitLabels: ["Workspaces", "Shared library", "Support"],
      options: [
        { id: "solo", name: "Solo", headline: "Personal projects", traits: ["1", false, "Community"] },
        { id: "team", name: "Team", headline: "Collaborative projects", traits: ["5", "Included", "Email"] },
      ],
      recommendedId: "team", reason: "The shared library fits your team workflow.",
    },
  },
  "assistant-ui/elements-cost-meter": {
    exportName: "CostMeter",
    props: { runCost: "$0.04", sessionCost: "$0.12", lines: [
      { model: "Sample Fast", inputTokens: 1200, outputTokens: 310, cost: "$0.01", share: 0.25 },
      { model: "Sample Plus", inputTokens: 2400, outputTokens: 820, cost: "$0.03", share: 0.75 },
    ] },
  },
  "assistant-ui/elements-elicitation-form": {
    exportName: "ElicitationForm",
    props: {
      server: "Sample workspace", message: "Choose the settings for this preview.", state: "request",
      fields: [
        { name: "project", label: "Project", kind: "text", value: "Design review", required: true },
        { name: "format", label: "Format", kind: "choice", value: "Brief", options: ["Brief", "Detailed"] },
      ],
    },
    setup: `function FormPreview({ Component, props }) {
      const [fields, setFields] = React.useState(props.fields);
      const [state, setState] = React.useState(props.state);
      return <Component {...props} fields={fields} state={state}
        onFieldChange={(name, value) => setFields(all => all.map(f => f.name === name ? {...f, value} : f))}
        onAccept={() => setState("accepted")} onDecline={() => setState("declined")} />;
    }`,
    render: "<FormPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-feedback-dialog": {
    exportName: "FeedbackDialog",
    props: { reasons: ["Unclear", "Incomplete", "Incorrect"], selected: [], note: "", sent: false },
    setup: `function FeedbackPreview({Component, props}) {
      const [selected, select] = React.useState(props.selected);
      const [note, setNote] = React.useState(props.note);
      const [sent, setSent] = React.useState(false);
      return <Component {...props} selected={selected} note={note} sent={sent}
        onNoteChange={setNote} onSubmit={() => setSent(true)}
        onToggleReason={reason => select(all => all.includes(reason) ? all.filter(v => v !== reason) : [...all, reason])} />;
    }`,
    render: "<FeedbackPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-launcher-bubble": {
    exportName: "LauncherBubble",
    props: { open: true, unread: 2, greeting: "How can we help?", prompts: ["Find a guide", "Review a project"] },
    setup: `function LauncherPreview({Component, props}) {
      const [open, setOpen] = React.useState(props.open);
      const [greeting, setGreeting] = React.useState(props.greeting);
      return <Component {...props} open={open} greeting={greeting}
        onToggle={() => setOpen(v => !v)} onPick={setGreeting} onStart={() => setGreeting(props.greeting)} />;
    }`,
    render: "<LauncherPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-map-answer": {
    exportName: "MapAnswer",
    props: { activeId: "park", route: true, pins: [
      { id: "park", label: "Park", detail: "Start here", x: 20, y: 62 },
      { id: "library", label: "Library", detail: "10 min walk", x: 48, y: 29 },
      { id: "cafe", label: "Café", detail: "Finish here", x: 76, y: 54 },
    ] },
    setup: `function MapPreview({Component, props}) {
      const [activeId, setActive] = React.useState(props.activeId);
      return <Component {...props} activeId={activeId} onSelect={setActive} />;
    }`,
    render: "<MapPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-model-picker": {
    exportName: "ModelPicker",
    props: { selectedId: "fast", models: [
      { id: "fast", name: "Fast", family: "Sample", context: "32K", price: "$", capabilities: ["Text"] },
      { id: "plus", name: "Plus", family: "Sample", context: "128K", price: "$$", capabilities: ["Text", "Vision"] },
    ] },
    setup: `function PickerPreview({Component, props}) {
      const [selectedId, select] = React.useState(props.selectedId);
      return <Component {...props} selectedId={selectedId} onSelect={select} />;
    }`,
    render: "<PickerPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-permission-grant": {
    exportName: "PermissionGrant",
    props: { capability: "Read sample notes", requester: "Preview assistant", reach: ["Design notes", "Review comments"], scope: "pending" },
    setup: `function GrantPreview({Component, props}) {
      const [scope, setScope] = React.useState(props.scope);
      return <Component {...props} scope={scope} onGrant={setScope} />;
    }`,
    render: "<GrantPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-question-flow": {
    exportName: "QuestionFlow",
    render: `<Component {...props} onComplete={() => Promise.resolve()} />`,
    props: { steps: [
      { id: "device", question: "Which screen should we review?", options: [
        { id: "desktop", value: "desktop", label: "Desktop" }, { id: "mobile", value: "mobile", label: "Mobile" },
      ] },
      { id: "focus", question: "What should we check?", options: [
        { id: "layout", value: "layout", label: "Layout" }, { id: "color", value: "color", label: "Colors" },
      ] },
    ] },
  },
  "assistant-ui/elements-schedule-card": {
    exportName: "ScheduleCard",
    props: { name: "Sample weekly review", cadence: "Every Monday", nextRun: "Monday at 09:00", enabled: true, history: [
      { id: "one", at: "Jan 5", ok: true }, { id: "two", at: "Jan 12", ok: false }, { id: "three", at: "Jan 19", ok: true },
    ] },
    setup: `function SchedulePreview({Component, props}) {
      const [enabled, setEnabled] = React.useState(props.enabled);
      return <Component {...props} enabled={enabled} onToggle={() => setEnabled(v => !v)} />;
    }`,
    render: "<SchedulePreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-settings-panel": {
    exportName: "SettingsPanel",
    props: {
      model: "Fast", models: ["Fast", "Plus"], systemPrompt: "Summarize the design notes.", temperature: 0.4,
      toggles: [
        { key: "sources", label: "Citations", detail: "Include references", on: true },
        { key: "brief", label: "Short answers", detail: "Prefer concise replies", on: false },
      ],
    },
    setup: `function SettingsPreview({Component, props}) {
      const [model, setModel] = React.useState(props.model);
      const [systemPrompt, setPrompt] = React.useState(props.systemPrompt);
      const [temperature, setTemperature] = React.useState(props.temperature);
      const [toggles, setToggles] = React.useState(props.toggles);
      return <Component {...props} model={model} systemPrompt={systemPrompt} temperature={temperature} toggles={toggles}
        onModelChange={setModel} onSystemPromptChange={setPrompt} onTemperatureChange={setTemperature}
        onToggle={key => setToggles(all => all.map(t => t.key === key ? {...t, on: !t.on} : t))} />;
    }`,
    render: "<SettingsPreview Component={Component} props={props} />",
  },
  "assistant-ui/elements-speaker-identity": {
    exportName: "SpeakerIdentity",
    props: { turns: [
      { id: "one", kind: "user", name: "Avery", text: "What changed today?" },
      { id: "two", kind: "agent", name: "Review assistant", text: "The search panel now supports keyboard navigation." },
    ] },
  },
  "assistant-ui/elements-subagent-list": {
    exportName: "SubagentList",
    props: {
      agents: [{ name: "Layout", model: "Sample Fast" }, { name: "Contrast", model: "Sample Plus" }],
      completedCount: 1, progress: [100, 65], showSummary: false, summaryAgent: { name: "Summary", model: "Sample Plus" },
    },
  },
  "assistant-ui/elements-thread-list": {
    exportName: "ThreadList",
    props: { activeIndex: 0, threads: [
      { id: "review", title: "Design review", time: "10:12" },
      { id: "search", title: "Search panel", time: "09:40", unread: true },
      { id: "notes", title: "Meeting notes", time: "Yesterday" },
    ] },
    setup: `function ThreadPreview({Component, props}) {
      const [activeIndex, select] = React.useState(props.activeIndex);
      return <Component {...props} activeIndex={activeIndex} onActiveIndexChange={select} />;
    }`,
    render: "<ThreadPreview Component={Component} props={props} />",
  },
};
