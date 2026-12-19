import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildHostSlotHtml,
  hostDisclosureMarkup,
  isEmptyContainer,
  mountNameFor,
  pageScheme,
  prepareHostStack,
  requestScheme,
  scopeLibraryTheme,
  sectionCopy,
  synthesizeReactProps,
} from "@uiux-agent/composer";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { findLibraryThemes, ingestStyleLibrary } from "@uiux-agent/ingest";

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

interface Row {
  id: string;
  slug: string;
  files: Array<{ fileName: string; content: string }>;
}

function catalog(rows: Row[]): string {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-theme-"));
  tempDirs.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, name TEXT, slug TEXT, title TEXT, description TEXT,
    registry_type TEXT, kind TEXT, category TEXT, framework TEXT, source_only INTEGER, source_url TEXT,
    tags_json TEXT, dependencies_json TEXT, files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, content_hash TEXT)`);
  const insert = db.prepare("INSERT INTO components VALUES (?, ?, ?, ?, ?, ?, '', 'registry:ui', 'component', 'ui', 'react', 0, '', '[]', '[]', ?, NULL, '', 'MIT', ?)");
  for (const row of rows) {
    const [sourceId] = row.id.split("/");
    const dir = path.join(root, "sources", sourceId!, row.slug);
    mkdirSync(dir, { recursive: true });
    for (const file of row.files) writeFileSync(path.join(dir, file.fileName), file.content, "utf8");
    const meta = row.files.map(({ fileName }) => ({ fileName, originalPath: fileName }));
    insert.run(row.id, sourceId!, sourceId!, row.slug, row.slug, row.slug, JSON.stringify(meta), `hash-${row.id}`);
  }
  db.close();
  return root;
}

const FOUNDATION = `/* Arc foundation */
:root {
  --background: #ffffff; --foreground: #111111; --surface: #f6f6f6; --border: #e5e5e5;
  --series-1: #2563eb; --series-2: #16a34a; --radius-md: 8px; --space-4: 16px; --font-sans: Inter;
}
:root[data-theme="dark"] { --background: #0b0b0b; --foreground: #fafafa; }
:focus-visible { outline: 2px solid var(--series-1); }
@media (max-width: 640px) { :root { --space-4: 12px; } }
@keyframes arc-fade { from { opacity: 0; } to { opacity: 1; } }
`;

const CHART = `export function LineChart({ label }: { label: string }) {
  return <svg style={{ stroke: "var(--series-1)", background: "var(--background)" }}><title>{label}</title></svg>;
}
`;
const PLAIN = `export function Badge({ text }: { text: string }) {
  return <span style={{ color: "var(--badge-ink)" }}>{text}</span>;
}
`;

describe("library foundation sheets", () => {
  it("finds a CSS-only theme row and ignores other stylesheets", () => {
    const files = new Map([
      ["arc-foundation/foundation.css", FOUNDATION],
      ["button-css/button.css", ".button { color: red; }"],
    ]);
    const themes = findLibraryThemes(
      [
        { slug: "arc-foundation", files: [{ fileName: "foundation.css" }] },
        { slug: "button-css", files: [{ fileName: "button.css" }] },
        { slug: "line-chart", files: [{ fileName: "line-chart.tsx" }] },
      ],
      (slug, fileName) => files.get(`${slug}/${fileName}`),
    );
    expect(themes.map((theme) => theme.slug)).toEqual(["arc-foundation"]);
    expect(themes[0]!.defines.has("--series-1")).toBe(true);
  });

  it("stores the sheet only with components that read its tokens, and the preview scopes it to the mount root", async () => {
    const dir = catalog([
      { id: "arcui/arc-foundation", slug: "arc-foundation", files: [{ fileName: "foundation.css", content: FOUNDATION }] },
      { id: "arcui/line-chart", slug: "line-chart", files: [{ fileName: "line-chart.tsx", content: CHART }] },
      { id: "arcui/badge", slug: "badge", files: [{ fileName: "badge.tsx", content: PLAIN }] },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({ styleLibraryDir: dir, store });
      expect(summary.libraryThemesLinked).toBe(1);
      expect(summary.ingestedComponents.sort()).toEqual(["arcui/badge", "arcui/line-chart"]);
      const chart = store.getPrivateVault("default", "arcui/line-chart")!;
      expect(chart.sourceFiles.map((file) => file.relativePath)).toEqual(["line-chart.tsx", "_library-theme/arc-foundation/foundation.css"]);
      expect(store.getPrivateVault("default", "arcui/badge")!.sourceFiles).toHaveLength(1);

      const closure = store.getPrivateBundleClosure("default", ["arcui/line-chart"]);
      const contract = store.getPublicContract("default", "arcui/line-chart")!;
      const host = prepareHostStack({
        nodes: [{ nodeId: "n1", region: "main", strategy: "reuse", componentId: contract.id, title: "Line Chart", summary: "", rationale: "r" }] as never,
        contracts: new Map([[contract.id, contract]]),
        closure,
        pageTitle: "Page",
        pageSummary: "Summary",
        lang: "en",
        scheme: "dark",
      });
      const css = host.bundle!.css;
      expect(css).toContain('.uiux-host-root[data-component-id="arcui/line-chart"] {');
      expect(css).not.toMatch(/(^|[\s}]):root\b/);
      expect(css).toContain('.uiux-host-root[data-component-id="arcui/line-chart"][data-theme="dark"]');
      expect(css).toContain("@keyframes arc-fade");
      expect(host.components.get(contract.id)!.themes).toHaveLength(1);
      expect(host.components.get(contract.id)!.files).not.toContain("_library-theme/arc-foundation/foundation.css");
      expect(host.mounts.get("n1")!.spec.scheme).toBe("dark");
    } finally {
      store.close();
    }
  });

  it("scopes :root, html and ordinary selectors, and nests inside @media", () => {
    const scoped = scopeLibraryTheme(FOUNDATION, "lib/x");
    const scope = '.uiux-host-root[data-component-id="lib/x"]';
    expect(scoped).toContain(`${scope} {`);
    expect(scoped).toContain(`${scope}[data-theme="dark"] {`);
    expect(scoped).toContain(`${scope} :focus-visible {`);
    expect(scoped).toMatch(/@media \(max-width: 640px\) \{\.uiux-host-root\[data-component-id="lib\/x"\] \{/);
    expect(scoped).toContain("@keyframes arc-fade { from { opacity: 0; } to { opacity: 1; } }");
    expect(scoped).not.toContain("Arc foundation");
    expect(scopeLibraryTheme("html, body.x { color: red }", "a")).toContain('.uiux-host-root[data-component-id="a"], .uiux-host-root[data-component-id="a"].x {');
  });

  it("tells a dark page from a light one", () => {
    expect(pageScheme("#090b10")).toBe("dark");
    expect(pageScheme("#fafafa")).toBe("light");
    expect(pageScheme(undefined)).toBe("dark");
    expect(requestScheme({ customizations: { brandColors: { surface: "#ffffff" } } } as never, null)).toBe("light");
  });
});

const PRICING_TYPES = `export interface PlanPrice { monthly: number; annual: number }
export interface Plan {
  id: string; name: string; tagline: string; price: PlanPrice | null; unit?: string; cta: string;
  featured?: boolean; badge?: string; features: string[]; footnote?: string;
}
`;
const PRICING = `import type { Plan } from "./types";
export interface SerifTiersProps { plans: Plan[]; eyebrow?: string; heading: string; subheading?: string; className?: string }
export function SerifTiers(props: SerifTiersProps) { return null; }
`;

describe("sample props for library components", () => {
  const zh = { title: "选择适合你的方案", summary: "按团队规模选择。", cjk: true };

  it("fills pricing plans from a type in another file, with prices, a featured plan and its badge", () => {
    const spec = synthesizeReactProps(PRICING, "SerifTiers", zh, { typeSources: [PRICING_TYPES] });
    const plans = spec.props.plans as Array<Record<string, unknown>>;
    expect(spec.props.heading).toBe("选择适合你的方案");
    expect(plans.map((plan) => plan.name)).toEqual(["入门版", "专业版", "企业版"]);
    expect(plans.map((plan) => (plan.price as { monthly: number }).monthly)).toEqual([19, 49, 99]);
    expect(plans[1]!.featured).toBe(true);
    expect(plans[1]!.badge).toBe("最受欢迎");
    expect(plans[0]!.badge).toBeUndefined();
    expect(plans[0]!.cta).toBe("开始使用");
    expect((plans[2]!.features as string[]).length).toBeGreaterThan((plans[0]!.features as string[]).length);
  });

  it("puts a neutral brand in wordmarks and copyright lines, and fills optional link groups", () => {
    const footer = `export interface WordmarkSpotlightFooterProps {
  wordmark: string; copyright?: string; groups?: { title: string; links: { label: string; href: string }[] }[]; className?: string;
}
export function WordmarkSpotlightFooter(props: WordmarkSpotlightFooterProps) { return null; }
`;
    const spec = synthesizeReactProps(footer, "WordmarkSpotlightFooter", zh);
    expect(spec.props.wordmark).toBe("你的品牌");
    expect(spec.props.copyright).toMatch(/^© \d{4} 你的品牌$/);
    const groups = spec.props.groups as Array<{ title: string; links: Array<{ label: string; href: string }> }>;
    expect(groups.map((group) => group.title)).toEqual(["产品", "公司", "资源"]);
    expect(groups[0]!.links[0]).toEqual({ label: "功能", href: "#" });
    const labels = groups.flatMap((group) => group.links.map((link) => link.label));
    expect(new Set(labels).size).toBe(labels.length);
    expect(groups[1]!.links[0]!.label).toBe("关于我们");
  });

  it("replaces a command search's demo groups and queries, and empties image lists that point at unshipped files", () => {
    const search = `export interface CommandSearchGroup { label: string; items: { label: string; icon?: string }[] }
export interface CommandSearchProps { queries?: string[]; groups?: CommandSearchGroup[]; faces?: string[]; height?: number }
export function CommandSearch(props: CommandSearchProps) { return null; }
`;
    const spec = synthesizeReactProps(search, "CommandSearch", zh, { localAssets: true });
    expect(spec.props.queries).toEqual(["打开设置", "搜索文档", "新建项目"]);
    const groups = spec.props.groups as Array<{ label: string; items: Array<{ label: string }> }>;
    expect(groups[0]!.label).toBe("常用");
    expect(groups[0]!.items[0]!.label).toBe("打开设置");
    expect(groups[1]!.items[0]!.label).toBe("前往仪表盘");
    expect(spec.props.faces).toEqual([]);
    expect(spec.props.height).toBeUndefined();
  });

  it("mounts a component instead of its preview block, and skips empty layout containers", () => {
    expect(mountNameFor("CtaSectionBlock", ["CtaSection", "CtaSectionBlock"])).toBe("CtaSection");
    expect(mountNameFor("HeroSection", ["HeroSection", "HeroSectionBlock"])).toBe("HeroSection");
    expect(mountNameFor("PricingDemo", ["PricingDemo"])).toBe("PricingDemo");
    expect(isEmptyContainer(["className", "children"])).toBe(true);
    expect(isEmptyContainer(["className", "children", "items"])).toBe(false);
    expect(isEmptyContainer([])).toBe(false);
  });

  it("gives sections neutral headings instead of component names", () => {
    const input = { pageTitle: "Acme", pageSummary: "Build faster", lang: "zh-CN" };
    expect(sectionCopy({ category: "pricing", name: "SerifTiers" }, "main", input).title).toBe("选择适合你的方案");
    expect(sectionCopy({ category: "marketing", name: "CtaSection" }, "detail", input).title).toBe("准备好开始了吗？");
    expect(sectionCopy({ category: "pricing", name: "SerifTiers" }, "hero", input).title).toBe("Acme");
    expect(sectionCopy({ category: "misc", name: "Widget" }, "main", input)).toEqual({ title: "Acme", summary: "Build faster" });
  });
});

describe("page shell", () => {
  const mount = { kind: "react", content: "placeholder", spec: { props: {}, callbacks: [], controlled: [], label: "Command", scheme: "dark" } } as never;

  it("marks the mount root dark on a dark page", () => {
    const html = buildHostSlotHtml("lib/x", mount);
    expect(html).toContain('class="uiux-host-root dark" data-theme="dark" data-uiux-mount="react"');
  });

  it("folds a toolbar search behind a trigger button", () => {
    const node = { nodeId: "t1", region: "toolbar", componentId: "lib/command-search", title: "Command Search", summary: "" } as never;
    const html = hostDisclosureMarkup(node, mount, "zh-CN");
    expect(html).toMatch(/^<details class="uiux-host-disclosure"><summary class="uiux-host-trigger">搜索<\/summary><div class="uiux-host-popover"><section /);
  });
});
