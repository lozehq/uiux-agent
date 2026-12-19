import type { GenerateUiRequest, HostStackProfile, PublicComponentContract, UiBlueprint } from "@uiux-agent/schema";

/**
 * Plane A section planning (spec 16, mother-first). Instead of taking the top
 * three components of one global search, each layout has a list of page
 * sections, and every section is searched on its own and filled with one
 * mother component whose category, name or tags fit that section. The hero is
 * chosen first and anchors the page style: later sections prefer the same
 * source library, style system and motion intensity, and components that ship
 * an author demo. A required section with no fitting mother component gets a
 * token-styled filler (CTA, footer); the page header stands in for a missing
 * hero. Sections the prompt names are always kept.
 */

type Region = UiBlueprint["nodes"][number]["region"];
type BlueprintNode = UiBlueprint["nodes"][number];
type Layout = UiBlueprint["layoutArchetype"];

export interface SectionSpec {
  key: string;
  region: Region;
  /** Retrieval intent for this section's own search. */
  query: string;
  /** Category, name or tag words a candidate must show to fill this section. */
  match: RegExp;
  /** Prompt words that name this section; a named section is always kept. */
  named: RegExp;
  need: "required" | "optional";
  /** A required section without a mother component is drawn as a token-styled filler. */
  filler?: { en: string; zh: string };
}

/** Maximum page sections; the blueprint allows a little more for explicit picks. */
export const MAX_SECTIONS = 7;

export const SECTION_LISTS: Partial<Record<Layout, SectionSpec[]>> = {
  landing: [
    { key: "nav", region: "toolbar", query: "navigation navbar header menu command palette", match: /\bnav|navbar|navigation|header|menu|command/i, named: /导航|菜单|命令面板|\bnav|navbar|menu|command/i, need: "optional" },
    { key: "hero", region: "hero", query: "hero banner landing first screen", match: /hero|banner/i, named: /首屏|主视觉|hero|banner/i, need: "required" },
    { key: "features", region: "main", query: "features benefits bento grid showcase", match: /feature|bento|benefit|showcase/i, named: /功能|卖点|亮点|feature|benefit/i, need: "required" },
    { key: "proof", region: "grid", query: "testimonials customer logos social proof reviews stats", match: /testimonial|logo.?(cloud|wall|marquee)|marquee|review|social.?proof|\bstats\b/i, named: /评价|口碑|客户|证言|testimonial|review|social proof/i, need: "optional" },
    { key: "pricing", region: "grid", query: "pricing plans tiers comparison", match: /pricing|price|\bplans?\b|tier/i, named: /定价|价格|套餐|pricing|price|\bplans?\b/i, need: "optional" },
    { key: "faq", region: "detail", query: "faq questions answers accordion", match: /\bfaq|questions?|accordion/i, named: /常见问题|问答|\bfaq|questions?/i, need: "optional" },
    { key: "cta", region: "detail", query: "call to action signup newsletter cta", match: /\bcta\b|call.to.action|sign.?up|newsletter|subscribe/i, named: /行动|注册|订阅|\bcta\b|sign.?up|subscribe/i, need: "required", filler: { en: "Ready to get started?", zh: "准备好开始了吗？" } },
    { key: "footer", region: "footer", query: "footer site links", match: /footer/i, named: /页脚|footer/i, need: "required", filler: { en: "Footer", zh: "页脚" } },
  ],
  dashboard: [
    { key: "toolbar", region: "toolbar", query: "toolbar filters command palette search", match: /toolbar|filter|command|search/i, named: /筛选|搜索|命令|toolbar|filter|search/i, need: "optional" },
    { key: "metrics", region: "main", query: "metrics kpi stats chart analytics", match: /metric|kpi|stat|chart|analytic|graph/i, named: /指标|图表|统计|metric|kpi|chart/i, need: "required" },
    { key: "data", region: "grid", query: "data table list cards grid", match: /table|data.?grid|list|card|bento/i, named: /表格|列表|table|list/i, need: "optional" },
    { key: "activity", region: "detail", query: "activity feed timeline detail panel", match: /activity|feed|timeline|detail|log/i, named: /动态|时间线|日志|activity|timeline|feed/i, need: "optional" },
    { key: "sidebar", region: "sidebar", query: "sidebar navigation", match: /sidebar|side.?nav/i, named: /侧边栏|sidebar/i, need: "optional" },
  ],
  workspace: [
    { key: "toolbar", region: "toolbar", query: "toolbar command palette menu", match: /toolbar|command|menu/i, named: /工具栏|命令|toolbar|command/i, need: "optional" },
    { key: "canvas", region: "main", query: "editor canvas board kanban workspace", match: /editor|canvas|board|kanban|workspace|workbench/i, named: /编辑器|画布|看板|editor|canvas|board|kanban/i, need: "required" },
    { key: "sidebar", region: "sidebar", query: "sidebar file tree navigation", match: /sidebar|tree|side.?nav/i, named: /侧边栏|目录树|sidebar|tree/i, need: "optional" },
    { key: "inspector", region: "detail", query: "inspector properties panel detail", match: /inspector|propert|panel|detail/i, named: /属性|面板|inspector|panel/i, need: "optional" },
  ],
  catalog: [
    { key: "toolbar", region: "toolbar", query: "search filters toolbar", match: /search|filter|toolbar/i, named: /搜索|筛选|search|filter/i, need: "optional" },
    { key: "hero", region: "hero", query: "hero banner collection header", match: /hero|banner/i, named: /首屏|hero|banner/i, need: "optional" },
    { key: "gallery", region: "grid", query: "gallery product cards grid collection", match: /gallery|product|card|grid|collection|bento/i, named: /画廊|商品|卡片|gallery|product|card/i, need: "required" },
    { key: "detail", region: "detail", query: "detail preview quick view", match: /detail|preview|quick.?view/i, named: /详情|预览|detail|preview/i, need: "optional" },
    { key: "footer", region: "footer", query: "footer site links", match: /footer/i, named: /页脚|footer/i, need: "optional" },
  ],
  "form-flow": [
    { key: "steps", region: "header", query: "stepper progress steps", match: /stepper|progress|steps?\b|wizard/i, named: /步骤|进度|stepper|progress|wizard/i, need: "optional" },
    { key: "form", region: "main", query: "form inputs checkout onboarding", match: /form|input|checkout|onboarding|sign.?in|login/i, named: /表单|结账|注册|登录|form|checkout|onboarding/i, need: "required" },
    { key: "summary", region: "detail", query: "order summary review panel", match: /summary|order|review|receipt/i, named: /摘要|订单|summary|order/i, need: "optional" },
  ],
};

export interface SectionCatalog {
  searchCapabilities(query: string, limit: number): Promise<PublicComponentContract[]>;
  /** Which of these components ship an author demo (a yes/no only, never the demo). */
  usageExampleIds?(ids: string[]): Set<string>;
  /**
   * Which of these components would mount natively on the host page, every file
   * they import included (a yes/no only). When some fit a section, the others are
   * passed over, so a section is not given a component that falls back to a card.
   */
  mountableIds?(ids: string[]): Set<string>;
}

export interface SectionPlanResult {
  nodes: BlueprintNode[];
  /** Mother components chosen, for the default title and the target framework. */
  contracts: PublicComponentContract[];
}

function libraryOf(id: string): string {
  const slash = id.indexOf("/");
  return slash > 0 ? id.slice(0, slash) : "";
}

function searchText(contract: PublicComponentContract): { strong: string; weak: string } {
  return {
    strong: `${contract.id} ${contract.category} ${contract.name} ${contract.displayName}`,
    weak: contract.visualTags.join(" "),
  };
}

function isCjk(text: string): boolean {
  return /[㐀-鿿]/.test(text);
}

/** Frameworks a component may have to mount on this page. */
function frameworkFits(contract: PublicComponentContract, framework: string | undefined): boolean {
  if (contract.framework === "html-css-js") return true;
  return !framework || contract.framework === framework;
}

interface Anchor {
  library?: string;
  styleSystem?: string;
  intensity?: string;
}

function score(contract: PublicComponentContract, rank: number, total: number, section: SectionSpec, anchor: Anchor, withDemo: Set<string>): number {
  const text = searchText(contract);
  let value = 1 - rank / Math.max(1, total);
  if (section.match.test(text.strong)) value += 0.3;
  if (withDemo.has(contract.id)) value += 0.3;
  if (anchor.library !== undefined && libraryOf(contract.id) === anchor.library) value += 0.25;
  if (anchor.styleSystem && contract.styleSystem === anchor.styleSystem) value += 0.1;
  if (anchor.intensity && contract.motionProfile?.intensity === anchor.intensity) value += 0.05;
  return value;
}

function fillerNode(section: SectionSpec, request: GenerateUiRequest, title: string): BlueprintNode {
  const zh = isCjk(request.prompt);
  const filler = section.filler!;
  return {
    nodeId: `node-custom/${section.key}`,
    region: section.region,
    strategy: "create",
    componentId: `custom/${section.key}`,
    title: section.key === "footer" ? title : zh ? filler.zh : filler.en,
    summary: section.key === "footer" ? "" : promptSummary(request.prompt),
    rationale: `Section ${section.key}: no mother component in the library fits this section, so a token-styled filler is drawn here (generated filler).`,
  };
}

/** The prompt's first clause, for a default title or a filler's text. */
export function promptSummary(prompt: string, max = 120): string {
  const first = prompt.trim().split(/[\n。！？!?]/)[0]!.trim();
  const text = first.length > 0 ? first : prompt.trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** A default page title from the prompt: its first clause, without a leading "make me a" verb. */
export function promptTitle(prompt: string): string {
  const clause = prompt.trim().split(/[\n。！？!?，,；;：:]|\.(?:\s|$)/)[0]!.trim();
  const stripped = clause
    .replace(/^(请|帮我|给我|麻烦)?\s*(做|生成|创建|设计|搭|写|制作)(一个|一份|一套|个)?\s*/u, "")
    .replace(/^(please\s+)?(build|create|make|design|generate)\s+(me\s+)?(an?\s+|the\s+)?/i, "")
    .trim();
  const title = stripped.length > 0 ? stripped : clause;
  const short = title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title;
  return short.length > 0 ? short.charAt(0).toUpperCase() + short.slice(1) : "Custom Experience";
}

/**
 * Plan one node per section. Returns null when the layout has no section list
 * or no section found a mother component (the caller falls back to one search).
 */
export async function planSections(input: {
  request: GenerateUiRequest;
  layout: Layout;
  catalog: SectionCatalog;
  hostStack?: HostStackProfile;
  title: string;
}): Promise<SectionPlanResult | null> {
  const list = SECTION_LISTS[input.layout];
  if (!list) return null;
  const { request, catalog } = input;
  const prompt = request.prompt;
  let framework: string | undefined = input.hostStack?.framework;
  const anchor: Anchor = {};
  const used = new Set<string>();
  const chosen = new Map<string, PublicComponentContract>();

  const pick = async (section: SectionSpec): Promise<PublicComponentContract | undefined> => {
    const seen = new Map<string, { contract: PublicComponentContract; rank: number }>();
    const best = (fits: Array<{ contract: PublicComponentContract; rank: number }>): PublicComponentContract => {
      const withDemo = catalog.usageExampleIds?.(fits.map(({ contract }) => contract.id)) ?? new Set<string>();
      return fits
        .map((item) => ({ ...item, value: score(item.contract, item.rank, 8, section, anchor, withDemo) }))
        .sort((a, b) => b.value - a.value || a.rank - b.rank)[0]!.contract;
    };
    let unmountable: Array<{ contract: PublicComponentContract; rank: number }> = [];
    for (const query of [`${section.query} ${promptSummary(prompt, 200)}`, section.query]) {
      const found = await catalog.searchCapabilities(query, 8);
      found.forEach((contract, rank) => {
        if (!seen.has(contract.id)) seen.set(contract.id, { contract, rank });
      });
      const fits = [...seen.values()].filter(({ contract }) => !used.has(contract.id)
        && frameworkFits(contract, framework)
        && (section.match.test(searchText(contract).strong) || section.match.test(searchText(contract).weak)));
      if (fits.length === 0) continue;
      if (!catalog.mountableIds) return best(fits);
      const mountable = catalog.mountableIds(fits.map(({ contract }) => contract.id));
      const ready = fits.filter(({ contract }) => mountable.has(contract.id));
      if (ready.length > 0) return best(ready);
      // None of these would mount; the wider search may still find one that does.
      unmountable = fits;
    }
    return unmountable.length > 0 ? best(unmountable) : undefined;
  };
  const take = (section: SectionSpec, contract: PublicComponentContract): void => {
    used.add(contract.id);
    chosen.set(section.key, contract);
    if (!framework && contract.framework !== "html-css-js") framework = contract.framework;
    if (anchor.library === undefined) {
      anchor.library = libraryOf(contract.id);
      anchor.styleSystem = contract.styleSystem;
      if (contract.motionProfile?.intensity) anchor.intensity = contract.motionProfile.intensity;
    }
  };

  // The hero anchors the page style, so it is picked first.
  const order = [...list].sort((a, b) => Number(b.key === "hero") - Number(a.key === "hero"));
  for (const section of order) {
    const contract = await pick(section);
    if (contract) take(section, contract);
  }
  if (chosen.size === 0) return null;

  const keep = (section: SectionSpec): boolean => section.need === "required" || section.named.test(prompt);
  const nodes: BlueprintNode[] = [];
  const contracts: PublicComponentContract[] = [];
  // Required and prompt-named sections first, then optional ones while there is room.
  const included = new Set(list.filter((section) => keep(section) && (chosen.has(section.key) || section.filler)).map((section) => section.key));
  for (const section of list) {
    if (included.size >= MAX_SECTIONS) break;
    if (!included.has(section.key) && chosen.has(section.key)) included.add(section.key);
  }
  for (const section of list) {
    if (!included.has(section.key)) continue;
    const contract = chosen.get(section.key);
    if (!contract) {
      nodes.push(fillerNode(section, request, input.title));
      continue;
    }
    contracts.push(contract);
    const override = request.nodeOverrides?.[contract.id];
    const customized = Boolean(override && Object.keys(override).length > 0);
    const named = section.named.test(prompt) ? " The prompt names this section." : "";
    nodes.push({
      nodeId: `node-${contract.id}`,
      region: section.region,
      strategy: customized ? "extend" : "reuse",
      componentId: contract.id,
      title: override?.title ?? contract.displayName,
      summary: override?.summary ?? contract.summary,
      ...(override?.variant ? { variant: override.variant } : {}),
      ...(override?.instructions ? { instructions: override.instructions } : {}),
      rationale: `Section ${section.key}: mother component whose category or name fits this section (${contract.category}), searched for this section alone.${named}`.slice(0, 400),
    });
  }
  return { nodes: nodes.slice(0, MAX_SECTIONS), contracts };
}
