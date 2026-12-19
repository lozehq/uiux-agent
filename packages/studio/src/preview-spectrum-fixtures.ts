import type { ReactPreviewFixture } from "./preview-fixtures.js";

const groups = [
  { title: "Product", links: [
    { label: "Overview", href: "#overview" },
    { label: "Pricing", href: "#pricing" },
    { label: "Changelog", href: "#changes" },
  ] },
  { title: "Resources", links: [
    { label: "Guides", href: "#guides" },
    { label: "API reference", href: "#api" },
    { label: "Support", href: "#support" },
  ] },
  { title: "Company", links: [
    { label: "About", href: "#about" },
    { label: "Careers", href: "#careers" },
  ] },
];
const brand = "Northline";
const links = [{ label: "Privacy", href: "#privacy" }, { label: "Terms", href: "#terms" }];
const footer = { brand, groups, links };

export const spectrumPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "spectrumui/ask-docs-footer": {
    exportName: "AskDocsFooter",
    props: {
      ...footer,
      suggestions: ["How do I start?", "Where are the guides?"],
      answer: "Create a workspace, then open the getting started guide to set up your first project.",
      citations: [{ index: 1, title: "Getting started", href: "#guides" }],
    },
  },
  "spectrumui/careers-footer": {
    exportName: "CareersFooter",
    props: { ...footer, roles: [
      { title: "Product designer", department: "Design", location: "Remote", type: "Full-time" },
      { title: "UI engineer", department: "Engineering", location: "London", type: "Full-time" },
    ] },
  },
  "spectrumui/dark-matrix": {
    exportName: "DarkMatrix",
    props: {
      heading: "Compare plans",
      plans: [
        { id: "solo", name: "Solo", tagline: "Personal projects", price: { monthly: 0, annual: 0 }, cta: "Start", features: ["One workspace"] },
        { id: "team", name: "Team", tagline: "Shared work", price: { monthly: 12, annual: 120 }, cta: "Try Team", featured: true, features: ["Shared projects"] },
        { id: "scale", name: "Scale", tagline: "Larger teams", price: null, cta: "Contact us", features: ["Custom limits"] },
      ],
      groups: [
        { label: "Workspace", rows: [
          { label: "Projects", values: ["3", "25", "Unlimited"] },
          { label: "Shared library", values: [false, true, true] },
        ] },
        { label: "Support", rows: [{ label: "Priority support", values: [false, false, true] }] },
      ],
    },
  },
  "spectrumui/diff-view": {
    exportName: "DiffView",
    props: { diffs: [
      { id: "label", path: "src/search.ts", additions: 1, deletions: 1, lines: [
        { type: "context", text: "export function searchLabel() {" },
        { type: "remove", text: "  return 'Find';" },
        { type: "add", text: "  return 'Search projects';" },
        { type: "context", text: "}" },
      ] },
      { id: "docs", path: "README.md", additions: 1, deletions: 0, lines: [
        { type: "add", text: "Search projects by name." },
      ] },
    ] },
  },
  "spectrumui/link-search-footer": { exportName: "LinkSearchFooter", props: footer },
  "spectrumui/mega-sitemap-footer": {
    exportName: "MegaSitemapFooter",
    props: { brand, columns: groups.map(group => ({ groups: [group] })), legal: links, regions: ["Canada", "Germany"], languages: ["English", "Deutsch"] },
  },
  "spectrumui/minimal-footer": { exportName: "MinimalFooter", props: { brand, clusters: groups } },
  "spectrumui/neural-grid-footer": { exportName: "NeuralGridFooter", props: { brand, groups, legal: links } },
  "spectrumui/newsletter-footer": { exportName: "NewsletterFooter", props: footer },
  "spectrumui/region-picker-footer": {
    exportName: "RegionPickerFooter",
    props: { ...footer, regions: [
      { id: "de", name: "Germany", flag: "🇩🇪", locale: "de-DE", currency: "EUR", residency: "Frankfurt", utcOffset: 1 },
      { id: "jp", name: "Japan", flag: "🇯🇵", locale: "ja-JP", currency: "JPY", residency: "Tokyo", utcOffset: 9 },
    ] },
  },
  "spectrumui/release-feed-footer": {
    exportName: "ReleaseFeedFooter",
    props: { ...footer, releases: [
      { version: "2.4", date: "2026-01-14", title: "Shared search filters", kind: "platform" },
      { version: "2.3", date: "2026-01-08", title: "New usage endpoint", kind: "api" },
      { version: "2.2", date: "2026-01-02", title: "Faster suggestions", kind: "model" },
    ] },
  },
  "spectrumui/sales-cta-footer": { exportName: "SalesCtaFooter", props: footer },
  "spectrumui/social-proof-footer": {
    exportName: "SocialProofFooter",
    props: { ...footer, stats: [
      { label: "Sample projects", value: 240 },
      { label: "Workspaces", value: 32 },
      { label: "Regions", value: 5 },
    ] },
  },
  "spectrumui/token-stream-footer": {
    exportName: "TokenStreamFooter",
    props: { ...footer, manifesto: "A shared place for teams to design, review and publish their work.", meta: [{ label: "Region", value: "Europe" }] },
  },
  "spectrumui/trust-center-footer": {
    exportName: "TrustCenterFooter",
    props: { ...footer, badges: [
      { id: "soc2", label: "Sample SOC 2", scope: "Example controls", issued: "Jan 2026", href: "#controls" },
      { id: "iso", label: "Sample ISO", scope: "Example policies", issued: "Jan 2026", href: "#policies" },
    ] },
  },
  "spectrumui/wordmark-spotlight-footer": {
    exportName: "WordmarkSpotlightFooter",
    props: { wordmark: brand, tagline: "A workspace for design teams.", groups, legal: links },
  },
};
