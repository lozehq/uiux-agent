import type { ReactPreviewFixture } from "./preview-fixtures.js";

const rows = [
  { id: "home", page: "Home", status: "Approved", issues: 0 },
  { id: "search", page: "Search", status: "Review", issues: 2 },
  { id: "settings", page: "Settings", status: "Draft", issues: 3 },
  { id: "help", page: "Help", status: "Approved", issues: 0 },
];

const columns = [
  { key: "page", header: "Page", sortable: true },
  { key: "status", header: "Status", sortable: true },
  { key: "issues", header: "Issues", sortable: true, align: "right" },
];

const table: ReactPreviewFixture = {
  exportName: "Table",
  entryFile: "index.tsx",
  props: { data: rows, columns, height: 270, selectable: true },
  render: `<Component {...props} getRowId={row => row.id} />`,
};

const team = (name: string, score: number) => ({ team: { name }, score });
const navigation = [
  { label: "Overview", href: "#overview" },
  { label: "Projects", href: "#projects" },
  { label: "Settings", href: "#settings" },
];

export const structuredPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "beui/candlestick-chart": {
    exportName: "CandlestickChart",
    props: {
      label: "Sample prices",
      candles: [42, 46, 44, 48, 51, 47, 49, 54, 52, 56, 58, 55].map((open, i) => {
        const close = open + [3, -2, 4, 2, -3, 1][i % 6]!;
        return {
          id: `day-${i + 1}`, label: `Jan ${i + 1}`, open, close,
          low: Math.min(open, close) - 2, high: Math.max(open, close) + 2,
          volume: 1200 + i * 140,
        };
      }),
    },
  },
  "beui/knockout-bracket": {
    exportName: "KnockoutBracket",
    props: {
      rounds: [
        { name: "Semifinals", matches: [
          { id: "s1", home: team("Atlas", 3), away: team("Echo", 1), status: "finished", winner: "home" },
          { id: "s2", home: team("Orbit", 1), away: team("Nova", 2), status: "finished", winner: "away" },
        ] },
        { name: "Final", matches: [
          { id: "final", home: team("Atlas", 2), away: team("Nova", 1), status: "finished", winner: "home" },
        ] },
      ],
    },
  },
  "beui/table": table,
  "beui/table-async": {
    ...table,
    setup: `function AsyncTablePreview({Component, props}) {
      const [loading, setLoading] = React.useState(true);
      React.useEffect(() => {
        const timer = setTimeout(() => setLoading(false), 350);
        return () => clearTimeout(timer);
      }, []);
      return <Component {...props} data={loading ? [] : props.data} loading={loading}
        getRowId={row => row.id} />;
    }`,
    render: "<AsyncTablePreview Component={Component} props={props} />",
  },
  "beui/table-editable": {
    ...table,
    props: { ...table.props, columns: columns.map(c => ({ ...c, editable: c.key !== "issues" })) },
    setup: `function EditableTablePreview({Component, props}) {
      const [data, setData] = React.useState(props.data);
      return <Component {...props} data={data} getRowId={row => row.id}
        onCellEdit={(id, key, value) => setData(all => all.map(row =>
          row.id === id ? {...row, [key]: value} : row))} />;
    }`,
    render: "<EditableTablePreview Component={Component} props={props} />",
  },
  "chanhdai/work-experience": {
    exportName: "WorkExperience",
    props: { experiences: [
      { id: "studio", companyName: "Sample Studio", isCurrentEmployer: true, positions: [
        { id: "lead", title: "Product Designer", employmentPeriod: { start: "01.2024" },
          employmentType: "Full-time", description: "Designing accessible search and navigation.",
          skills: ["Design systems", "Accessibility"], isExpanded: true },
        { id: "intern", title: "Design Intern", employmentPeriod: { start: "04.2023", end: "12.2023" },
          description: "Maintained the component library.", skills: ["Prototyping"] },
      ] },
    ] },
  },
  "crucibleui/semaphore": {
    exportName: "Semaphore",
    props: {
      rows: ["Preview", "Build"].map((label, row) => ({
        label,
        segments: Array.from({ length: 24 }, (_, i) => ({
          status: (i + row * 5) % 13 === 0 ? "delayed" : "ready",
          label: `${label} ${i + 1}`,
        })),
      })),
      colors: { ready: "#16835d", delayed: "#d97706" },
      axis: ["24 hours ago", "Now"],
    },
  },
  "cult-ui/bg-animated-gradient": {
    exportName: "GradientAnimation",
    props: {
      animationDuration: 5,
      gradients: [
        { centerX: 20, centerY: 25, stops: [{ color: "#8b5cf6", position: 0 }, { color: "#172554", position: 100 }] },
        { centerX: 78, centerY: 70, stops: [{ color: "#0ea5e9", position: 0 }, { color: "#312e81", position: 100 }] },
        { centerX: 40, centerY: 45, stops: [{ color: "#2dd4bf", position: 0 }, { color: "#312e81", position: 100 }] },
      ],
    },
    render: `<div style={{ position: "relative", width: "100%", height: "min(560px, 90dvh)" }}><Component {...props} /></div>`,
  },
  "cult-ui/collab-avatar": {
    exportName: "CollabAvatar",
    props: { name: "Jordan Gilliam", color: "#0070F3", size: 36 },
    render: `<div className="flex items-center justify-center gap-3 p-4">
      <Component name="Jordan Gilliam" color="#0070F3" size={36} />
      <Component name="Alex Kim" color="#7928CA" size={36} />
      <Component name="Sam Taylor" color="#EB3672" size={36} />
      <Component name="Jo" color="#00C2A8" size={36} />
    </div>`,
  },
  "cult-ui/collab-toolbar": {
    exportName: "CollabToolbar",
    props: {
      groups: [["desktop", "layers"], "avatars", ["chat", "menu"]],
      avatars: [{ name: "Avery" }, { name: "Sam" }],
    },
  },
  "devl/docs-layout": {
    exportName: "DocsLayout",
    props: {
      nav: [{ label: "Getting started", items: navigation }],
      currentHref: "#overview", breadcrumbs: ["Guides", "Overview"],
      title: "Workspace overview", lead: "Organize your projects and design reviews.",
      sections: [
        { id: "projects", title: "Projects", content: "Create a project for each product area." },
        { id: "settings", title: "Settings", content: "Choose the default theme and review workflow." },
      ],
    },
  },
  "devl/filter-bar": {
    exportName: "FilterBar",
    props: { issues: [
      { id: "UI-12", title: "Review keyboard focus", status: "in_review", assignee: "riley", priority: "high", labels: ["design"], estimate: 3 },
      { id: "UI-15", title: "Fix mobile spacing", status: "todo", assignee: "sam", priority: "medium", labels: ["bug", "design"], estimate: 2 },
      { id: "UI-18", title: "Update onboarding guide", status: "done", assignee: "noor", priority: "low", labels: ["docs"], estimate: 1 },
    ] },
  },
  "devl/intake-survey": {
    exportName: "IntakeSurvey",
    props: {
      questions: [
        { id: "role", kind: "single", title: "What is your role?", options: ["Designer", "Developer", "Product manager"] },
        { id: "goals", kind: "multi", title: "What do you want to explore?", options: ["Components", "Layouts", "Accessibility"], max: 2 },
      ],
      doneTitle: "Preview complete", doneText: "Your sample answers stay in this preview.",
    },
  },
  "devl/mega-footer": {
    exportName: "MegaFooter",
    props: {
      brand: { name: "Northline", tagline: "A workspace for product teams.", href: "#overview" },
      columns: [
        { title: "Workspace", links: navigation },
        { title: "Resources", links: [{ label: "Documentation", href: "#docs" }, { label: "Support", href: "#help" }] },
      ],
      legal: [{ label: "Privacy", href: "#privacy" }, { label: "Terms", href: "#terms" }],
    },
  },
  "devl/pricing-table": {
    exportName: "PricingTable",
    props: {
      plans: [
        { id: "solo", name: "Solo", description: "For individual work", monthly: 0, yearly: 0, cta: "Start", highlights: ["Three projects", "Personal workspace"] },
        { id: "team", name: "Team", description: "For shared projects", monthly: 15, yearly: 12, cta: "Try Team", featured: true, highlights: ["Shared library", "Review workflow"] },
        { id: "studio", name: "Studio", description: "For larger teams", monthly: 35, yearly: 28, cta: "Choose Studio", highlights: ["Unlimited projects", "Priority support"] },
      ],
      features: [{ name: "Collaboration", rows: [
        { label: "Shared library", values: { solo: false, team: true, studio: true } },
        { label: "Projects", values: { solo: "3", team: "25", studio: "Unlimited" } },
      ] }],
    },
  },
  "devl/triage-desk": {
    exportName: "TriageDesk",
    props: { items: [
      { id: "copy", title: "Review release notes", agent: "Writing assistant", kind: "Copy", risk: 0.4,
        body: [{ text: "The search layout has changed. " }, { text: "Review the new wording.", risk: "medium", note: "Check the terminology." }] },
      { id: "design", title: "Review heading", agent: "Design assistant", kind: "Design", risk: 0.2,
        body: [{ text: "Use a shorter heading for small screens." }] },
    ] },
  },
  // Both exports already own their correct defaults, including icon components.
  "prestigeui/footer-wordmark": { exportName: "FooterWordmark" },
  "prestigeui/marquee-rows": { exportName: "MarqueeRows" },
  "aceternity/floating-navbar": {
    exportName: "FloatingNav",
    props: { navItems: navigation.map(item => ({ name: item.label, link: item.href })) },
    setup: `import { Home, Folder, Settings } from "lucide-react";
      function FloatingNavPreview({Component, props}) {
        const icons = [Home, Folder, Settings];
        React.useEffect(() => {
          // The original navbar appears on upward scroll away from the top.
          // Prime its scroll direction once, then leave scrolling to the user.
          let frame = requestAnimationFrame(() => {
            window.scrollTo(0, Math.round(innerHeight * 0.8));
            frame = requestAnimationFrame(() => {
              frame = requestAnimationFrame(() => window.scrollTo(0, Math.round(innerHeight * 0.45)));
            });
          });
          return () => cancelAnimationFrame(frame);
        }, []);
        return <div style={{width:"100%", minHeight:"240dvh"}}>
          <Component {...props} navItems={props.navItems.map((item, index) => {
            const Icon = icons[index];
            return {...item, icon: <Icon size={16} aria-label={item.name} />};
          })} />
        </div>;
      }`,
    render: "<FloatingNavPreview Component={Component} props={props} />",
  },
};
