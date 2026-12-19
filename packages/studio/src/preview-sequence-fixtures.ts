import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { domePreviewImages } from "./preview-image-fixtures.js";

const currencies = [
  { code: "USD", name: "US Dollar", symbol: "$", decimals: 2 },
  { code: "EUR", name: "Euro", symbol: "€", decimals: 2 },
  { code: "JPY", name: "Japanese Yen", symbol: "¥", decimals: 0 },
];

const rotatingText: ReactPreviewFixture = {
  exportName: "default",
  props: { texts: ["Explore", "Design", "Build", "Review"] },
  render: `<div className="flex items-center gap-3 text-2xl font-semibold"><Component {...props} /></div>`,
};

export const sequencePreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "aceternity/hero-parallax": {
    exportName: "HeroParallax",
    props: {
      products: Array.from({ length: 15 }, (_, index) => ({
        title: `Landscape study ${index + 1}`,
        link: `#study-${index + 1}`,
        thumbnail: domePreviewImages[index % domePreviewImages.length]!.src,
      })),
    },
  },
  "aceternity/sticky-scroll-reveal": {
    exportName: "StickyScroll",
    props: {
      content: [
        { title: "Explore", description: "Browse the component library and identify a suitable starting point.", content: "Component library" },
        { title: "Review", description: "Check layout, typography and interaction at smaller widths.", content: "Responsive review" },
        { title: "Publish", description: "Prepare the reviewed design for handoff.", content: "Design handoff" },
      ],
    },
  },
  "reactbits/rotatingtext-js-css": rotatingText,
  "reactbits/rotatingtext-js-tw": rotatingText,
  // These components already provide complete native defaults. Do not replace
  // their nested data with generic Studio rows, columns or options.
  "spectrumui/board-empty": { exportName: "BoardEmpty" },
  "spectrumui/cohort-chart": { exportName: "CohortChart", entryFile: "cohort-chart.tsx" },
  "devl/sparkline-table": { exportName: "SparklineTable" },
  "kokonutui/wheel-picker": { exportName: "default" },
  "cult-ui/color-picker": {
    exportName: "ColorPicker",
    props: { color: "#4967d6" },
    setup: `function ColorPreview({ Component, props }) {
      const [color, setColor] = React.useState(props.color);
      return <Component {...props} color={color} onChange={setColor} />;
    }`,
    render: `<ColorPreview Component={Component} props={props} />`,
  },
  "cult-ui/illustration-comment-bubble": {
    exportName: "CommentBubble",
    props: {
      user: "Avery",
      color: "#3658ba",
      deviceIcons: ["desktop", "phone"],
      children: "The search field is easier to find in this layout.",
    },
  },
  "cult-ui/kanban-board": {
    exportName: "Column",
    props: {
      columns: [
        { id: "todo", title: "To do", status: "todo", cards: [
          { id: "labels", title: "Review navigation labels", tags: [{ label: "Design", variant: "design" }], assignee: { name: "Avery" } },
          { id: "keyboard", title: "Check keyboard navigation", tags: [{ label: "Feature", variant: "feature" }] },
        ] },
        { id: "in-progress", title: "In progress", status: "in-progress", cards: [
          { id: "mobile", title: "Adjust mobile spacing", tags: [{ label: "Improvement", variant: "improvement" }] },
        ] },
        { id: "done", title: "Done", status: "done", cards: [
          { id: "colors", title: "Verify text contrast", tags: [{ label: "Done", variant: "done" }] },
        ] },
      ],
    },
    setup: `function BoardPreview({ Component, props }) {
      const [columns, setColumns] = React.useState(props.columns);
      const [dragState, setDragState] = React.useState(null);
      function move(cardId, from, to) {
        setDragState(null);
        if (from === to) return;
        setColumns(current => {
          const card = current.find(c => c.id === from)?.cards.find(c => c.id === cardId);
          if (!card || !current.some(c => c.id === to)) return current;
          return current.map(c => c.id === from
            ? {...c, cards: c.cards.filter(item => item.id !== cardId)}
            : c.id === to ? {...c, cards: [...c.cards, card]} : c);
        });
      }
      return <div className="w-full min-w-0 overflow-x-auto">
        <div className="grid grid-cols-3 gap-4 p-3" style={{minWidth: 680, minHeight: 320}}>
          {columns.map(column => <Component key={column.id} column={column} onDrop={move}
            dragState={dragState} setDragState={setDragState} />)}
        </div>
      </div>;
    }`,
    render: `<BoardPreview Component={Component} props={props} />`,
  },
  "devl/article-cards": {
    exportName: "ArticleCards",
    props: {
      articles: [
        { title: "Making search easier to use", excerpt: "How a shorter path improves discovery.", href: "#search", tags: ["Design", "Research"], minutes: 5, date: "2026-01-12", author: { name: "Avery Chen" }, cover: "rings" },
        { title: "A better focus indicator", href: "#focus", tags: ["Accessibility"], minutes: 3, date: "2026-01-08", author: { name: "Sam Lee" }, cover: "dots" },
        { title: "Building a responsive grid", href: "#grid", tags: ["Engineering"], minutes: 7, date: "2026-01-04", author: { name: "Alex Park" }, cover: "waves" },
      ],
    },
  },
  "devl/changelog": {
    exportName: "Changelog",
    props: { releases: [
      { version: "2.4.0", date: "2026-01-12", title: "Command palette", media: "palette", changes: [
        { type: "new", text: "Search commands by name." },
        { type: "improved", text: "Restore focus after closing the palette." },
      ] },
      { version: "2.3.1", date: "2026-01-05", title: "Responsive charts", media: "chart", changes: [
        { type: "fixed", text: "Keep chart labels inside narrow panels." },
      ] },
    ] },
  },
  "devl/facets": {
    exportName: "Facets",
    props: { groups: [
      { id: "status", label: "Status", defaultOpen: true, options: [
        { value: "draft", label: "Draft", count: 4 }, { value: "review", label: "In review", count: 8 },
      ] },
      { id: "category", label: "Category", options: [
        { value: "design", label: "Design", count: 7 }, { value: "engineering", label: "Engineering", count: 5 },
      ] },
    ] },
  },
  "devl/go-no-go": {
    exportName: "GoNoGo",
    props: {
      request: {
        agent: "Design assistant",
        action: "Review the proposed text change",
        risk: "low",
        reason: "Local preview only. No files will be changed.",
        preview: { type: "diff", file: "labels.ts", lines: [
          { kind: "-", text: "const title = 'Find';" },
          { kind: "+", text: "const title = 'Search projects';" },
        ] },
      },
    },
  },
  "devl/shortcut-sheet": {
    exportName: "ShortcutSheet",
    props: { groups: [
      { title: "Navigation", shortcuts: [
        { label: "Search", keys: [["Mod", "K"]] },
        { label: "Close dialog", keys: [["Escape"]] },
      ] },
      { title: "Editing", shortcuts: [
        { label: "Undo", keys: [["Mod", "Z"]] },
        { label: "Redo", keys: [["Mod", "Shift", "Z"]] },
      ] },
    ] },
    render: `<Component {...props}><span>Keyboard shortcuts</span></Component>`,
  },
  "obsidianui/status-bars": {
    exportName: "StatusBars",
    props: {
      label: "Sample service availability",
      current: "up",
      maxDays: 30,
      days: Array.from({ length: 30 }, (_, i) => ({
        date: `2026-01-${String(i + 1).padStart(2, "0")}`,
        status: i === 12 ? "degraded" : "up",
        downtime: 0,
        degraded: i === 12 ? 18 : 0,
      })),
    },
  },
  "panelui-web/currency-input": {
    exportName: "CurrencyInput",
    entryFile: "index.tsx",
    props: { currencies, label: "Amount", defaultValue: { code: "USD", amount: 250 } },
  },
  "panelui-web/exchange": {
    exportName: "Exchange",
    entryFile: "index.tsx",
    props: { currencies, rates: { USD: 1, EUR: 0.92, JPY: 150 }, defaultValue: { from: "USD", to: "EUR", amount: 100 } },
    render: `<Component {...props}>
      <TargetMod.ExchangeField side="from" label="You send" />
      <TargetMod.ExchangeSwap />
      <TargetMod.ExchangeField side="to" label="They receive" />
    </Component>`,
  },
};

export function needsSequenceScrollStage(id: string): boolean {
  return Object.hasOwn(sequencePreviewFixtures, id) &&
    !id.startsWith("reactbits/") &&
    !["cult-ui/color-picker", "cult-ui/illustration-comment-bubble", "devl/shortcut-sheet"].includes(id);
}
