import { extractDemoProps } from "./demo-props.js";
import { reactPropNames, synthesizeReactProps, synthesizeVueProps, vuePropNames } from "./host-props.js";
import type { HostPropsContext, HostPropsSpec } from "./host-props-types.js";
import type {
  HostContentComponent,
  HostContentContract,
  HostContentInput,
  HostContentNode,
  HostContentSource,
  HostNodeContent,
} from "./host-content-types.js";

const CJK = /[㐀-鿿豈-﫿]/;

/** "极光首屏 / Aurora Hero" -> the part that matches the page language. */
export function displayTitle(title: string, lang: string): string {
  const parts = title.split(/\s+[/|｜]\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return title;
  const wantCjk = lang.toLowerCase().startsWith("zh") || lang.toLowerCase().startsWith("ja");
  return parts.find((part) => CJK.test(part) === wantCjk) ?? parts[0] ?? title;
}

export function isCjkLang(lang: string): boolean {
  const lower = lang.toLowerCase();
  return lower.startsWith("zh") || lower.startsWith("ja");
}

interface SectionCopy {
  zh: [string, string];
  en: [string, string];
}

/** Neutral section headings by what the component is (its category and name), never its name itself. */
const SECTION_COPY: Array<[RegExp, SectionCopy]> = [
  [/pricing|price|plan|tier/, { zh: ["选择适合你的方案", "按团队规模选择，随时可以升级。"], en: ["Choose your plan", "Pick the plan that fits your team. Upgrade any time."] }],
  [/testimonial|review|social[-\s]?proof|logo|customer|trust/, { zh: ["深受团队信赖", "从初创团队到大型企业都在使用。"], en: ["Trusted by teams everywhere", "From startups to large companies."] }],
  [/faq|question/, { zh: ["常见问题", "还有其他问题？随时联系我们。"], en: ["Frequently asked questions", "Still have questions? Get in touch."] }],
  [/cta|call[-\s]?to[-\s]?action|signup|sign-up|newsletter/, { zh: ["准备好开始了吗？", "几分钟即可完成配置，免费开始。"], en: ["Ready to get started?", "Set up in minutes and start for free."] }],
  [/feature|bento|benefit|capabilit|service/, { zh: ["核心功能", "把团队需要的一切放在同一个地方。"], en: ["Everything you need", "All the tools your team needs, in one place."] }],
  [/stat|metric|number/, { zh: ["用数据说话", "持续增长的用户和使用量。"], en: ["By the numbers", "Steady growth in users and usage."] }],
  [/team|about/, { zh: ["关于我们", "认识我们背后的团队。"], en: ["About us", "Meet the team behind the product."] }],
  [/contact/, { zh: ["联系我们", "我们通常在一个工作日内回复。"], en: ["Get in touch", "We usually reply within one business day."] }],
];

/** Visible heading and subcopy: the page's own for the hero and bars, neutral copy for the rest. */
export function sectionCopy(
  contract: Pick<HostContentContract, "category" | "name">,
  region: string,
  input: Pick<HostContentInput, "pageTitle" | "pageSummary" | "lang">,
): { title: string; summary: string } {
  const page = { title: input.pageTitle, summary: input.pageSummary };
  if (region === "hero" || region === "header" || region === "toolbar") return page;
  const text = `${contract.category} ${contract.name}`.toLowerCase();
  const copy = SECTION_COPY.find(([pattern]) => pattern.test(text))?.[1];
  if (!copy) return page;
  const [title, summary] = isCjkLang(input.lang) ? copy.zh : copy.en;
  return { title, summary };
}

/** HTML heading and subcopy use page copy; other slots retain the component's own text. */
function slotValues(names: string[], input: HostContentInput): Record<string, string> {
  const slots: Record<string, string> = {};
  for (const name of names) {
    if (/headline|title|heading/.test(name)) slots[name] = input.pageTitle;
    else if (/subcopy|subtitle|description|body|summary/.test(name) && input.pageSummary && input.pageSummary !== input.pageTitle) {
      slots[name] = input.pageSummary;
    }
  }
  return slots;
}

/** Fill one node's content without depending on source preparation, caches or bundling. */
export function buildNodeContent(
  component: HostContentComponent,
  contract: HostContentContract,
  node: HostContentNode,
  input: HostContentInput,
): HostNodeContent {
  const label = displayTitle(node.title, input.lang);
  const section = sectionCopy(contract, node.region, input);
  const copy = input.override;
  const ctx: HostPropsContext = {
    title: copy?.title ?? section.title,
    summary: copy?.summary ?? section.summary,
    ...(node.variant ? { variant: node.variant } : {}),
    cjk: isCjkLang(input.lang),
  };
  const propsOptions = { componentId: contract.id, typeSources: component.typeSources, localAssets: component.localAssets };
  const empty: HostPropsSpec = { props: {}, callbacks: [], controlled: [] };
  let spec = empty;
  let content: HostContentSource = "defaults";
  try {
    const kind = component.kind;
    if ((kind === "react" || kind === "vue") && component.propsSource) {
      spec = kind === "react"
        ? synthesizeReactProps(component.propsSource, component.mountName, ctx, propsOptions)
        : synthesizeVueProps(component.propsSource, ctx, propsOptions);
      const filled = Object.keys(spec.props).filter((key) => !(key === "variant" && node.variant));
      if (filled.length > 0) content = "placeholder";
      if (component.examples.length > 0) {
        const allowed = kind === "react" ? reactPropNames(component.propsSource, component.mountName, component.typeSources) : vuePropNames(component.propsSource);
        // A controlled demo's literal value must not freeze a native
        // uncontrolled widget whose callback only reports an action here.
        const nativeStateProps = spec.callbacks.flatMap((name) => {
          const match = /^on([A-Z]\w*)Change$/.exec(name);
          return match ? [match[1]!.charAt(0).toLowerCase() + match[1]!.slice(1)] : [];
        });
        const demo = extractDemoProps(component.examples, kind, {
          componentName: component.mountName,
          allowed,
          exclude: [...spec.callbacks, ...nativeStateProps, ...spec.controlled.map((pair) => pair.prop), ...spec.controlled.map((pair) => pair.event)],
          privatePaths: input.privatePaths,
        });
        if (Object.keys(demo.props).length > 0) {
          // The blueprint's variant choice stands over the demo's.
          const { variant: _demoVariant, ...rest } = demo.props;
          const explicitCopy = Object.fromEntries(Object.entries(spec.props).filter(([, value]) =>
            (copy?.title !== undefined && value === ctx.title) || (copy?.summary !== undefined && value === ctx.summary)));
          spec = { ...spec, props: { ...spec.props, ...(node.variant ? rest : demo.props), ...explicitCopy } };
          content = "demo";
        }
      }
    }
  } catch {
    spec = empty;
    content = "defaults";
  }
  const slots = component.kind === "html" ? slotValues(component.slotNames, input) : undefined;
  return {
    spec: { ...spec, label, ...(slots && Object.keys(slots).length > 0 ? { slots } : {}), ...(input.scheme ? { scheme: input.scheme } : {}) },
    content,
  };
}
