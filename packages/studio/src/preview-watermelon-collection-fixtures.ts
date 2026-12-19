import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { watermelonAvatar } from "./preview-watermelon-assets.js";

const people = ["Avery", "Rowan", "Mina", "Kai"].map((name, index) => ({
  name, avatar: watermelonAvatar(index), color: ["#446e97", "#875e9a", "#33846d", "#ba7548"][index]!,
}));

const linkGroups = [
  { title: "Product", links: [{ label: "Overview", href: "#overview" }, { label: "Integrations", href: "#integrations" }, { label: "Pricing", href: "#pricing" }] },
  { title: "Resources", links: [{ label: "Guides", href: "#guides" }, { label: "Documentation", href: "#docs" }, { label: "Updates", href: "#updates" }] },
  { title: "Company", links: [{ label: "About", href: "#about" }, { label: "Careers", href: "#careers" }, { label: "Contact", href: "#contact" }] },
];
const brand = { brandName: "Northline", linkGroups };
const copyright = "© 2026 Northline Studio";
const mark = `import { Layers as BrandMark } from "lucide-react";`;
const branded = `<Component {...props} logo={<BrandMark size={28} aria-hidden="true" />} />`;

const integrations: ReactPreviewFixture = {
  exportName: "IntegrationsCard",
  props: {
    title: "Integrations",
    items: [
      ["Calendar", "PRODUCTIVITY", "Internal", "Schedule meetings and reminders"],
      ["Repository", "DEVELOPMENT", "Marketplace", "Sync branches and pull requests"],
      ["Campaigns", "MARKETING", "Third-party", "Review campaign performance"],
      ["Contacts", "SALES", "Internal", "Keep customer details up to date"],
      ["Documents", "PRODUCTIVITY", "Marketplace", "Publish shared project notes"],
      ["Issues", "DEVELOPMENT", "Third-party", "Connect tickets to releases"],
      ["Newsletter", "MARKETING", "Marketplace", "Organize mailing lists"],
      ["Pipeline", "SALES", "Third-party", "Track deals and follow-ups"],
    ].map(([name, entities, tag, description], index) => ({
      id: `integration-${index}`, name, entities, description, tags: [tag],
      triggers: index + 2, actions: 12 - index, available: index !== 5,
    })),
  },
  setup: `import { CalendarDays, GitBranch, Megaphone, Users, FileText, Bug, Mail, ChartColumn } from "lucide-react";
    const integrationIcons = [CalendarDays, GitBranch, Megaphone, Users, FileText, Bug, Mail, ChartColumn];`,
  render: `<Component {...props} items={props.items.map((item, index) => {
    const Icon = integrationIcons[index];
    return { ...item, icon: <Icon size={20} aria-hidden="true" /> };
  })} />`,
};

const task: ReactPreviewFixture = {
  exportName: "TaskWidget",
  props: {
    data: {
      title: "Review mobile layout", priority: "High", status: "In progress",
      progress: 50, completedCount: 2, totalCount: 4, assignees: people.slice(0, 3),
      subtasks: [
        { id: "spacing", title: "Check spacing", completed: true },
        { id: "type", title: "Review typography", completed: true },
        { id: "focus", title: "Test keyboard focus", completed: false },
        { id: "contrast", title: "Check contrast", completed: false },
      ],
    },
  },
  render: `<div className="mx-auto w-full min-w-0 max-w-md p-3"><Component {...props} /></div>`,
};

const trades: ReactPreviewFixture = {
  exportName: "TradeSummary",
  props: {
    date: "Jan 12",
    trades: [
      { id: "a", asset: "ES", session: "Morning", market: "Index", strategy: "Range break",
        description: "Morning session review", pnl: 245.5, sparklineData: [14, 16, 13, 19, 18, 23, 26],
        tags: ["Morning", "Review"], contracts: 2, side: "LONG" },
      { id: "b", asset: "NQ", session: "Afternoon", market: "Index", strategy: "Reversal",
        description: "Afternoon session review", pnl: -87.25, sparklineData: [24, 23, 26, 20, 21, 14, 16],
        tags: ["Afternoon", "Journal"], contracts: 1, side: "SHORT" },
    ],
  },
  render: `<div className="mx-auto w-full min-w-0 max-w-3xl overflow-x-auto"><Component {...props} /></div>`,
};

// An explicit export with no supplied props preserves authored destructuring
// defaults instead of injecting unrelated generic data from the smart harness.
export const watermelonCollectionFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "watermelon/blog-4": { exportName: "default" },
  "watermelon/data-table-11": {
    entryFile: "data-table-11.tsx",
    exportName: "default",
    render: `<div className="mx-auto w-full min-w-0 max-w-5xl overflow-x-auto p-3">
      <Component {...props} />
    </div>`,
  },
  "watermelon/footer-12": { exportName: "Footer12" },
  "watermelon/footer-13": { exportName: "Footer13" },
  "watermelon/footer-14": { exportName: "Footer14" },
  "watermelon/footer-15": { exportName: "Footer15" },
  "watermelon/footer-16": { exportName: "Footer16" },
  "watermelon/footer-23": { exportName: "default" },
  "watermelon/footer-31": { exportName: "Footer31" },
  "watermelon/pricing-4": { exportName: "default" },
  "watermelon/team-3": { exportName: "default" },
  "watermelon/avatar-group": {
    exportName: "AvatarGroup",
    props: { people },
    render: `<Component className="-space-x-2">
      {props.people.map(person => <div key={person.name}>
        <img width={44} height={44} className="size-11 rounded-full border-2 border-background" src={person.avatar} alt={person.name} />
        <TargetMod.AvatarGroupTooltip>{person.name}</TargetMod.AvatarGroupTooltip>
      </div>)}
    </Component>`,
  },
  "watermelon/cta-4": {
    exportName: "PerformanceOverview",
    props: {
      title: "Track your", accentWord: "progress", subtitle: "Compare weekly and monthly activity in one place.",
      ctaLabel: "Switch period",
      periods: [
        { id: "week", label: "This week", metrics: [
          { id: "views", label: "Views", value: "8,420", changePercent: 12, icon: "chart" },
          { id: "users", label: "Users", value: "1,280", changePercent: 6, icon: "users" },
        ], activities: [
          { id: "signup", title: "New accounts", timestamp: "Today", value: "+42", isPositive: true },
          { id: "cancel", title: "Cancellations", timestamp: "Yesterday", value: "-3", isPositive: false },
        ] },
        { id: "month", label: "This month", metrics: [
          { id: "views", label: "Views", value: "32,760", changePercent: 18, icon: "chart" },
          { id: "users", label: "Users", value: "4,820", changePercent: 9, icon: "users" },
        ], activities: [
          { id: "signup", title: "New accounts", timestamp: "This month", value: "+184", isPositive: true },
          { id: "cancel", title: "Cancellations", timestamp: "This month", value: "-12", isPositive: false },
        ] },
      ],
    },
    setup: `function PeriodPreview({ Component, props }) {
      const [index, setIndex] = React.useState(0);
      return <Component {...props} defaultPeriodId={props.periods[index].id}
        onCtaClick={() => setIndex(i => (i + 1) % props.periods.length)} />;
    }`,
    render: `<PeriodPreview Component={Component} props={props} />`,
  },
  "watermelon/faq-5": {
    exportName: "Faq5",
    props: { categories: [
      { title: "Projects", description: "Working with your team", items: [
        { question: "How do I start a project?", answer: "Choose New project and give it a name." },
        { question: "Can I invite a teammate?", answer: "Open Members and select Invite." },
      ] },
      { title: "Sharing", items: [
        { question: "Who can see a draft?", answer: "Only members you have invited to the project." },
        { question: "Can I revoke a link?", answer: "Open Sharing and disable the link." },
      ] },
    ] },
  },
  "watermelon/footer-1": {
    exportName: "Footer1", setup: mark, render: branded,
    props: { ...brand, copyright, newsletterTitle: "Studio notes", newsletterDescription: "Monthly design and engineering updates." },
  },
  "watermelon/footer-2": {
    exportName: "Footer2",
    props: { ...brand, copyright, tagline: "Tools for creative teams", socialText: "Find us online",
      newsletterTitle: "Studio notes", newsletterSubtitle: "Get the monthly digest." },
    setup: mark + `\nimport { Mail, Globe } from "lucide-react";`,
    render: `<Component {...props} logo={<BrandMark size={28} />} socialLinks={[
      { label: "Email", href: "mailto:studio@example.com", icon: <Mail size={18} /> },
      { label: "Website", href: "#overview", icon: <Globe size={18} /> },
    ]} />`,
  },
  "watermelon/footer-29": { exportName: "Footer29", props: brand, setup: mark, render: branded },
  "watermelon/footer-30": {
    exportName: "Footer30",
    props: { heading: "Let’s build together.", columns: linkGroups, bigText: "Northline", copyright,
      location: "London", time: "10:30 GMT", bottomLinks: [
        { label: "Privacy", href: "#privacy" }, { label: "Terms", href: "#terms" },
      ] },
  },
  "watermelon/integration-card": integrations,
  "watermelon/integration-card-base": integrations,
  "watermelon/motion-carousel": {
    exportName: "MotionCarousel", props: { slides: [0, 1, 2, 3, 4] },
    render: `<div className="mx-auto w-full min-w-0 max-w-2xl p-3"><Component {...props} /></div>`,
  },
  "watermelon/task-widget-disclosure": task,
  "watermelon/task-widget-disclosure-base": task,
  "watermelon/trade-summary": trades,
  "watermelon/trade-summary-base": trades,
};
