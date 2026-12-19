import type { ReactPreviewFixture } from "./preview-fixtures.js";

const code = `export function formatCount(count: number) {
  return count.toLocaleString("en-US");
}`;
const codeFile = { name: "format-count.ts", code, language: "ts" };
const actionItems = [
  { id: "follow", label: "Follow" },
  { id: "following", label: "Following" },
];

export const contentPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "aicss/code-block": { exportName: "CodeBlock", props: { code, lang: "typescript" } },
  "watermelon/code-block": { exportName: "CodeBlock", props: { code, language: "typescript" } },
  "ai-elements/code-block": {
    exportName: "CodeBlock",
    props: { code, language: "typescript", showLineNumbers: true },
    render: `<Component {...props}>
      <TargetMod.CodeBlockHeader>
        <TargetMod.CodeBlockTitle><TargetMod.CodeBlockFilename>format-count.ts</TargetMod.CodeBlockFilename></TargetMod.CodeBlockTitle>
        <TargetMod.CodeBlockActions><TargetMod.CodeBlockCopyButton /></TargetMod.CodeBlockActions>
      </TargetMod.CodeBlockHeader>
    </Component>`,
  },
  "devl/code-block": {
    exportName: "CodeBlock",
    props: { files: [codeFile, { name: "package.json", language: "json", code: '{\n  "type": "module"\n}' }] },
  },
  "spectrumui/faq-tabs-card": { exportName: "FAQTabsCard" },
  "amicro/ai-reasoning-trace": { exportName: "AiReasoningTrace" },
  "beautifului/entity-chip": { exportName: "EntityChip", props: { name: "Northwind Studio" } },
  "cossui/toast": {
    exportName: "ToastProvider",
    render: `<Component position="bottom-right"><button type="button" className="rounded-lg border px-4 py-2 text-sm" onClick={() => TargetMod.toastManager.add({ title: "Settings saved", description: "Your layout is ready.", type: "success" })}>Show notification</button></Component>`,
  },
  "hextaui/toast": {
    exportName: "Toaster",
    render: `<><button type="button" className="rounded-lg border px-4 py-2 text-sm" onClick={() => TargetMod.toast.success("Settings saved", { description: "Your layout is ready." })}>Show notification</button><Component {...props} /></>`,
  },
  "sona-ui/code-block": { exportName: "default", props: { filename: codeFile.name, code, language: "typescript" } },
  "beui/action-swap-blur": { exportName: "ActionSwapBlurButton", props: { items: actionItems } },
  "beui/action-swap-cascade": { exportName: "ActionSwapCascadeButton", props: { items: actionItems } },
  "beui/action-swap-roll": { exportName: "ActionSwapRollButton", props: { items: actionItems } },
  "devl/account-card": {
    exportName: "AccountCard",
    props: {
      user: { name: "Morgan Lee", email: "morgan@example.com", initials: "ML", plan: "Pro" },
      steps: [{ id: "profile", label: "Set up your profile", done: true }, { id: "invite", label: "Invite a teammate" }],
    },
    setup: `import { UserRound, Settings, CreditCard } from "lucide-react";
      const items = [
        { id: "profile", label: "Profile", icon: UserRound },
        { id: "settings", label: "Settings", icon: Settings },
        { id: "billing", label: "Billing", icon: CreditCard },
      ];`,
    render: `<Component {...props} items={items} />`,
  },
  "devl/branch-graph": {
    exportName: "BranchGraph",
    props: {
      commits: [
        { sha: "90e6401", message: "Merge navigation changes", author: { name: "Morgan Lee" }, date: "2026-11-19T10:30:00Z", parents: ["5c2152b", "786b162"], refs: [{ type: "branch", name: "main", current: true }] },
        { sha: "786b162", message: "Improve keyboard navigation", author: { name: "Casey Chen" }, date: "2026-11-19T10:00:00Z", parents: ["1b2e63a"], stats: { files: 3, additions: 18, deletions: 4 } },
        { sha: "5c2152b", message: "Update spacing tokens", author: { name: "Morgan Lee" }, date: "2026-11-19T09:00:00Z", parents: ["1b2e63a"] },
        { sha: "1b2e63a", message: "Publish release 1.2", author: { name: "Casey Chen" }, date: "2026-11-18T16:00:00Z", parents: [], refs: [{ type: "tag", name: "v1.2.0" }] },
      ],
    },
  },
  "devl/flag-playground": {
    exportName: "FlagPlayground",
    setup: `import { defineFields, f } from "@qnot/core";
      const fields = defineFields({ environment: f.text({ label: "Environment" }) });`,
    render: '<Component {...props} fields={fields} />',
    props: {
      flags: [{
        key: "new-navigation", description: "Enable the updated navigation in staging.",
        variants: [{ id: "on", name: "Enabled", tone: "green" }, { id: "off", name: "Disabled", tone: "gray" }],
        rules: [{ name: "Staging", when: { kind: "group", combinator: "and", children: [{ kind: "rule", field: "environment", operator: "eq", value: "staging" }] }, serve: "on" }],
        rollout: { on: 0, off: 100 },
      }],
      presets: [{ name: "Staging", context: { environment: "staging" } }, { name: "Production", context: { environment: "production" } }],
    },
  },
  "devl/alert-rules": {
    exportName: "AlertRules",
    setup: `import { defineFields, f } from "@qnot/core";
      const fields = defineFields({ errors: f.number({ label: "Checkout errors" }), minutes: f.number({ label: "Duration" }) });`,
    render: '<Component {...props} fields={fields} />',
    props: {
      metrics: ["errors"], durationField: "minutes",
      incidents: [
        { id: "burst", title: "Checkout error spike", day: 11, at: "Nov 11 · 09:14", errors: 12, minutes: 6 },
        { id: "retry", title: "Retry rate increased", day: 17, at: "Nov 17 · 11:08", errors: 7, minutes: 3 },
      ],
      actions: [{ id: "notify", name: "Notify the on-call team" }],
      defaultTrigger: { metric: "errors", operator: "gt", threshold: 10, minutes: 5 },
      defaultAction: "notify",
    },
  },
  "chanhdai/share-menu": {
    exportName: "ShareMenu",
    props: { title: "Navigation preview", url: "/" },
    setup: `import { Toaster } from "@/components/ui/toast";`,
    render: `<><Component {...props} /><Toaster /></>`,
  },
  "chanhdai/brand-assets-menu": {
    exportName: "BrandAssetsMenu",
    props: { brandGuidelinesURL: "#brand-guidelines", brandAssetsURL: "#brand-assets" },
    setup: `import { Toaster } from "@/components/ui/toast";
      const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 3 21 12 12 21 3 12Z" /></svg>';`,
    render: `<><Component {...props} logomarkSVG={logo} logotypeSVG={logo} logomark={<span aria-hidden="true">◇</span>}>
      <button type="button" className="rounded-lg border px-4 py-2 text-sm">Right-click for brand assets</button>
    </Component><Toaster /></>`,
  },
  "aceternity/code-block": {
    exportName: "CodeBlock",
    props: { filename: codeFile.name, code, language: "typescript", highlightLines: [2] },
  },
  "aceternity/animated-testimonials": {
    exportName: "AnimatedTestimonials",
    props: {
      testimonials: [
        { name: "Morgan Lee", designation: "Design lead", quote: "The navigation feels clearer, and reviewing small changes is much easier.", src: "https://images.unsplash.com/photo-1534528741775-53994a69da69?w=640&auto=format&fit=crop&q=80" },
        { name: "Casey Chen", designation: "Frontend engineer", quote: "We can compare the interaction states before wiring them into a real page.", src: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=640&auto=format&fit=crop&q=80" },
      ],
    },
  },
  "aceternity/apple-cards-carousel": {
    exportName: "Carousel",
    props: {
      cards: [
        { title: "Alpine journal", category: "Field notes", description: "A collection of routes and observations from the high country.", src: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=800&auto=format&fit=crop&q=80" },
        { title: "Forest archive", category: "Field notes", description: "A record of the native plants along the trail.", src: "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=800&auto=format&fit=crop&q=80" },
      ],
    },
    render: `<Component items={props.cards.map(({ description, ...card }, index) => (
      <TargetMod.Card key={card.title} index={index} card={{ ...card, content: <p>{description}</p> }} />
    ))} />`,
  },
};
