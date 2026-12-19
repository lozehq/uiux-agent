import ts from "typescript";
import type {
  ControlledProp,
  HostPropsContext,
  HostPropsCoreOptions,
  HostPropsSpec,
  ParsedHostProps,
} from "./host-props-types.js";

/**
 * Generic sample props derived from React/Vue declarations (Plane B only).
 * Required props use neutral copy; optional props keep native defaults except
 * visible content lists and selected decoration. No asset-specific adaptation.
 */
const MAX_DEPTH = 4;
const LIST_SIZE = 3;
const NODE_TYPES = new Set(["ReactNode", "ReactElement", "JSX.Element", "Element", "VNode", "Component"]);

type Decls = Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>;

/** Neutral brand name for wordmarks and copyright lines. */
export function brandPlaceholder(cjk: boolean): string {
  return cjk ? "你的品牌" : "Your Brand";
}

function pick<T>(list: T[], index: number, fallback: T): T {
  return list.length > 0 ? list[index % list.length] ?? fallback : fallback;
}

interface PlaceholderSet {
  titles: string[];
  details: string[];
}

/**
 * Neutral placeholder copy by list kind, distinct per item. Generic on
 * purpose: real copy comes from a demo example or from Claude mode.
 */
const PLACEHOLDERS: Record<string, { en: PlaceholderSet; zh: PlaceholderSet }> = {
  feature: {
    en: {
      titles: ["Built for speed", "Works with your stack", "Secure by default", "Insights at a glance"],
      details: [
        "Pages load fast and stay responsive as you grow.",
        "Connect the tools your team already uses.",
        "Access controls and audit logs come standard.",
        "See what matters without digging through reports.",
      ],
    },
    zh: {
      titles: ["快速上手", "无缝集成", "默认安全", "一目了然"],
      details: ["几分钟完成配置，随业务增长依然流畅。", "连接团队已经在用的工具。", "权限控制和操作记录开箱即用。", "关键数据集中呈现，无需翻找报表。"],
    },
  },
  action: {
    en: {
      titles: [
        "Open settings", "Search documentation", "Create a project",
        "Go to dashboard", "Go to billing", "Go to team",
        "Keyboard shortcuts", "Contact support", "What's new",
      ],
      details: [],
    },
    zh: { titles: ["打开设置", "搜索文档", "新建项目", "前往仪表盘", "前往账单", "前往团队", "快捷键", "联系支持", "更新日志"], details: [] },
  },
  task: {
    en: { titles: ["Draft the brief", "Review the design", "Ship the update", "Plan next sprint"], details: [] },
    zh: { titles: ["撰写需求", "评审设计", "发布更新", "规划下个迭代"], details: [] },
  },
  perk: {
    en: { titles: ["Unlimited projects", "Priority support", "Advanced analytics", "Single sign-on"], details: [] },
    zh: { titles: ["不限项目数", "优先支持", "高级分析", "单点登录"], details: [] },
  },
  plan: {
    en: {
      titles: ["Starter", "Pro", "Enterprise"],
      details: ["For individuals and small teams getting started.", "For growing teams that need more.", "For companies with custom needs."],
    },
    zh: { titles: ["入门版", "专业版", "企业版"], details: ["适合个人和小团队起步。", "适合成长中的团队。", "适合有定制需求的企业。"] },
  },
  link: {
    en: { titles: ["Features", "Pricing", "Changelog", "About", "Careers", "Contact", "Blog", "Docs", "Help center"], details: [] },
    zh: { titles: ["功能", "价格", "更新日志", "关于我们", "招聘", "联系我们", "博客", "文档", "帮助中心"], details: [] },
  },
};

const FOOTER_GROUPS = { en: ["Product", "Company", "Resources"], zh: ["产品", "公司", "资源"] };

/** Optional top-level lists that hold the component's visible content (its defaults are demo copy). */
const CONTENT_LISTS = /^(groups|queries|items|sections|columns|links|plans|tiers|features|steps|faqs|questions)$/;
/** Optional image lists, emptied when the component's images point at files that never ship. */
const IMAGE_LISTS = /face|avatar|image|photo|logo|media|gallery|people|picture/i;

function singular(name: string): string {
  if (/ies$/.test(name)) return name.replace(/ies$/, "y");
  return name.replace(/s$/, "");
}

const GROUPS = { en: ["General", "Navigation", "Help"], zh: ["常用", "导航", "帮助"] };
const TAGS = { en: ["Design", "Research", "Launch"], zh: ["设计", "调研", "发布"] };

/** Which placeholder set a list belongs to, from the list or type name being filled. */
function placeholderKind(name: string, parent: string, component = ""): string | undefined {
  const text = `${name} ${parent}`.toLowerCase();
  if (/action|command|quer(y|ies)|search/.test(`${text} ${component.toLowerCase()}`)) return "action";
  if (/link|nav|menu/.test(text)) return "link";
  if (/card|task|issue|ticket|todo/.test(text)) return "task";
  if (/tier|plan|package|pricing/.test(text) && /feature|perk|benefit|include/.test(name.toLowerCase())) return "perk";
  if (/feature|item|bento|benefit|highlight|service|capabilit/.test(text)) return "feature";
  return undefined;
}

function placeholderText(kind: string | undefined, detail: boolean, ctx: HostPropsContext, index: number): string {
  const set = kind ? PLACEHOLDERS[kind]?.[ctx.cjk ? "zh" : "en"] : undefined;
  const list = set ? (detail ? set.details : set.titles) : [];
  if (list.length > 0) return list[index % list.length]!;
  const n = index + 1;
  if (detail) return ctx.cjk ? `第 ${n} 项的简短说明。` : `A short description of item ${n}.`;
  return ctx.cjk ? `条目 ${n}` : `Item ${n}`;
}

function textFor(name: string, ctx: HostPropsContext, index: number, top: boolean, parent = "", component = ""): string {
  const key = name.toLowerCase();
  const lang = ctx.cjk ? "zh" : "en";
  const plans = PLACEHOLDERS.plan![lang];
  const planParent = /tier|plan|package|pricing/i.test(parent);
  if (/wordmark|brand|company|sitename|logotext/.test(key)) return brandPlaceholder(ctx.cjk);
  if (/copyright/.test(key)) return `© ${new Date().getFullYear()} ${brandPlaceholder(ctx.cjk)}`;
  if (!top && /^(name|title|label)$/.test(key) && planParent) return pick(plans.titles, index, plans.titles[0]!);
  if (!top && /^(tagline|description|summary|subtitle)$/.test(key) && planParent) return pick(plans.details, index, plans.details[0]!);
  if (/^(cta|ctalabel|ctatext|buttonlabel|buttontext|actionlabel)$/.test(key)) {
    return planParent && index === 2 ? (ctx.cjk ? "联系销售" : "Contact sales") : ctx.cjk ? "开始使用" : "Get started";
  }
  if (!top && /^(name|title|label|heading)$/.test(key) && /^(group|section|categor|column)/i.test(parent)) {
    const groups = /footer/i.test(component) ? FOOTER_GROUPS[lang] : GROUPS[lang];
    return pick(groups, index, groups[0]!);
  }
  if (!top && /^(name|title|label)$/.test(key) && /column|lane|stage|status/i.test(parent)) {
    return pick(ctx.cjk ? ["待办", "进行中", "已完成"] : ["To do", "In progress", "Done"], index, "To do");
  }
  if (key === "id" || key.endsWith("id")) return `item-${index + 1}`;
  if (/shortcut|hotkey|keys?$/.test(key)) return pick(["⌘K", "⌘P", "⌘/", "⌘J"], index, "⌘K");
  if (/group|category|section|kind/.test(key)) return pick(GROUPS[lang], index, GROUPS[lang][0]!);
  if (/badge|ribbon/.test(key)) return planParent ? (ctx.cjk ? "最受欢迎" : "Most popular") : ctx.cjk ? "新" : "New";
  if (/tag|eyebrow/.test(key)) return pick(TAGS[lang], index, TAGS[lang][0]!);
  if (/^(href|url|link)$/.test(key)) return "#";
  if (/url|href|src|image|icon|avatar/.test(key)) return "";
  const detail = /desc|summary|subtitle|subcopy|body|content|text|caption|detail|tagline/.test(key);
  if (top) return detail ? ctx.summary : ctx.title;
  return placeholderText(placeholderKind(name, parent, component), detail, ctx, index);
}

function numberFor(name: string, index: number, parent = ""): number {
  const key = name.toLowerCase();
  if (/price|amount|cost/.test(key) || (/price|cost/i.test(parent) && /month|year|annual|amount|value/.test(key))) {
    const monthly = pick([19, 49, 99], index, 19);
    return /year|annual/.test(key) ? Math.round(monthly * 0.8) : monthly;
  }
  if (/percent|progress|ratio/.test(key)) return pick([72, 45, 88], index, 50);
  if (/count|total|value|score/.test(key)) return pick([128, 64, 256], index, 1);
  return index + 1;
}

function entityName(name: ts.EntityName): string {
  return ts.isIdentifier(name) ? name.text : `${entityName(name.left)}.${name.right.text}`;
}

function typeName(node: ts.TypeNode): string | undefined {
  if (ts.isTypeReferenceNode(node)) return entityName(node.typeName);
  return undefined;
}

function isNodeLike(node: ts.TypeNode): boolean {
  const name = typeName(node);
  if (!name) return false;
  return NODE_TYPES.has(name) || NODE_TYPES.has(name.replace(/^React\./, ""));
}

function isFunctionType(node: ts.TypeNode): boolean {
  if (ts.isFunctionTypeNode(node)) return true;
  if (ts.isParenthesizedTypeNode(node)) return isFunctionType(node.type);
  if (ts.isUnionTypeNode(node)) return node.types.some(isFunctionType);
  const name = typeName(node);
  return Boolean(name && /Handler$|Callback$|^Dispatch$/.test(name));
}

function literalValue(node: ts.TypeNode): string | number | boolean | undefined {
  if (!ts.isLiteralTypeNode(node)) return undefined;
  const lit = node.literal;
  if (ts.isStringLiteral(lit)) return lit.text;
  if (ts.isNumericLiteral(lit)) return Number(lit.text);
  if (lit.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (lit.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}

function membersOf(node: ts.TypeNode | undefined, decls: Decls, depth: number): ts.TypeElement[] {
  if (!node || depth > MAX_DEPTH) return [];
  if (ts.isTypeLiteralNode(node)) return [...node.members];
  if (ts.isParenthesizedTypeNode(node)) return membersOf(node.type, decls, depth);
  if (ts.isIntersectionTypeNode(node)) return node.types.flatMap((part) => membersOf(part, decls, depth + 1));
  const name = typeName(node);
  const decl = name ? decls.get(name) : undefined;
  if (!decl) return [];
  if (ts.isInterfaceDeclaration(decl)) return [...decl.members];
  return membersOf(decl.type, decls, depth + 1);
}

function elementType(node: ts.TypeNode): ts.TypeNode | undefined {
  if (ts.isParenthesizedTypeNode(node) || (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword)) {
    return elementType(node.type);
  }
  if (ts.isArrayTypeNode(node)) return node.elementType;
  if (ts.isTypeReferenceNode(node) && /^(Readonly)?Array$/.test(entityName(node.typeName))) return node.typeArguments?.[0];
  return undefined;
}

interface GenState {
  decls: Decls;
  ctx: HostPropsContext;
  /** Name of the component being mounted, a hint for placeholder copy. */
  component?: string;
  localAssets?: boolean;
  /** Name of the list or object being filled, e.g. "tier". */
  parent?: string;
  /** Position of the object being filled inside its own list (tier 0, 1, 2 …). */
  ownerIndex?: number;
}

function valueFor(
  name: string,
  node: ts.TypeNode,
  state: GenState,
  index: number,
  depth: number,
  top: boolean,
): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (ts.isParenthesizedTypeNode(node)) return valueFor(name, node.type, state, index, depth, top);
  if (isNodeLike(node) || isFunctionType(node)) return undefined;
  switch (node.kind) {
    case ts.SyntaxKind.StringKeyword: return textFor(name, state.ctx, index, top, state.parent, state.component);
    case ts.SyntaxKind.NumberKeyword: return numberFor(name, index, state.parent);
    case ts.SyntaxKind.BooleanKeyword: return /highlight|featured|popular|recommended/i.test(name) ? index === 1 : false;
    default: break;
  }
  const literal = literalValue(node);
  if (literal !== undefined) return literal;
  if (ts.isUnionTypeNode(node)) {
    const literals = node.types.map(literalValue).filter((value) => value !== undefined);
    if (literals.length > 0) {
      if (top && name === "variant" && state.ctx.variant && literals.includes(state.ctx.variant)) return state.ctx.variant;
      return literals[0];
    }
    const concrete = node.types.find((part) => part.kind !== ts.SyntaxKind.UndefinedKeyword && part.kind !== ts.SyntaxKind.NullKeyword);
    return concrete ? valueFor(name, concrete, state, index, depth, top) : undefined;
  }
  const item = elementType(node);
  if (item) {
    const items: unknown[] = [];
    // Perks grow with the tier: Starter lists 2, Pro 3, Enterprise 4, so tiers never repeat one list.
    const perks = placeholderKind(singular(name), state.parent ?? "") === "perk";
    const size = perks ? Math.min(2 + (state.ownerIndex ?? 0), PLACEHOLDERS.perk!.en.titles.length) : LIST_SIZE;
    // A list nested in the n-th group continues the placeholder copy, so groups never repeat each other's items.
    const offset = !top && !perks && state.ownerIndex !== undefined ? state.ownerIndex * size : 0;
    for (let i = 0; i < size; i++) {
      const value = valueFor(singular(name), item, state, i + offset, depth + 1, false);
      if (value !== undefined) items.push(value);
    }
    return items;
  }
  const referenced = typeName(node);
  const members = membersOf(node, state.decls, depth);
  if (members.length > 0) return objectFor(members, { ...state, parent: `${name} ${referenced ?? ""}`, ownerIndex: index }, index, depth + 1, false);
  const alias = referenced ? state.decls.get(referenced) : undefined;
  if (alias && ts.isTypeAliasDeclaration(alias)) return valueFor(name, alias.type, state, index, depth + 1, top);
  return undefined;
}

function memberName(member: ts.TypeElement): string | undefined {
  if (!member.name) return undefined;
  if (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) return member.name.text;
  return undefined;
}

function objectFor(members: ts.TypeElement[], state: GenState, index: number, depth: number, top: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const member of members) {
    if (!ts.isPropertySignature(member) || !member.type) continue;
    const name = memberName(member);
    if (!name) continue;
    const optional = Boolean(member.questionToken);
    if (optional && top && state.localAssets && elementType(member.type) && IMAGE_LISTS.test(name)) {
      out[name] = [];
      continue;
    }
    // Optional nested fields: highlight flags everywhere, other decoration on the first item only
    // (on the featured, second item for pricing plans).
    const planParent = /tier|plan|package|pricing/i.test(state.parent ?? "");
    const decorative =
      /highlight|featured|popular/i.test(name) ||
      (index === (planParent ? 1 : 0) && /badge|ribbon/i.test(name)) ||
      (index === 0 && /colspan|span|tag|shortcut/i.test(name));
    if (optional && !top && !decorative) continue;
    const literalUnion = ts.isUnionTypeNode(member.type) && member.type.types.every((part) => literalValue(part) !== undefined);
    if (optional && !top && literalUnion && ts.isUnionTypeNode(member.type)) {
      out[name] = literalValue(member.type.types[member.type.types.length - 1]!);
      continue;
    }
    const contentList =
      top && ((CONTENT_LISTS.test(name) && Boolean(elementType(member.type))) || /^(copyright|wordmark|brand)$/i.test(name));
    if (optional && top && !(name === "variant" && state.ctx.variant) && !contentList) continue;
    const value = valueFor(name, member.type, state, index, depth, top);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

function specFromMembers(members: ts.TypeElement[], state: GenState): HostPropsSpec {
  const props = objectFor(members, state, 0, 0, true);
  const callbacks: string[] = [];
  const controlled: ControlledProp[] = [];
  const names = new Set(members.map(memberName).filter((name): name is string => Boolean(name)));
  for (const member of members) {
    if (!ts.isPropertySignature(member) || !member.type) continue;
    const name = memberName(member);
    if (!name || !/^on[A-Z]/.test(name) || !isFunctionType(member.type)) continue;
    const pair = /^on([A-Z]\w*)Change$/.exec(name);
    const prop = pair ? pair[1]!.charAt(0).toLowerCase() + pair[1]!.slice(1) : undefined;
    const valueMember = prop ? members.find((entry) => memberName(entry) === prop) : undefined;
    // Do not turn string IDs into boolean state. An optional prop with a
    // defaultX counterpart already has a native uncontrolled implementation,
    // including its own opener (e.g. ModelPicker); preserve that implementation.
    const nativeDefault = Boolean(valueMember && ts.isPropertySignature(valueMember) && valueMember.questionToken && pair && names.has(`default${pair[1]}`));
    const booleanValue = valueMember && ts.isPropertySignature(valueMember) && valueMember.type?.kind === ts.SyntaxKind.BooleanKeyword;
    if (prop && booleanValue && !nativeDefault) {
      controlled.push({ prop, event: name, initial: !/^(open|expanded|visible|show)$/.test(prop) });
      delete props[prop];
    } else {
      callbacks.push(name);
    }
  }
  return { props, callbacks, controlled };
}

function collectDecls(source: ts.SourceFile, decls: Decls = new Map()): Decls {
  const visit = (node: ts.Node): void => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) decls.set(node.name.text, node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return decls;
}

function firstParamType(source: ts.SourceFile, componentName: string): ts.TypeNode | undefined {
  let found: ts.TypeNode | undefined;
  const fromFunction = (fn: ts.SignatureDeclarationBase): void => {
    const param = fn.parameters[0];
    if (param?.type) found ??= param.type;
  };
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === componentName) fromFunction(node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === componentName && node.initializer) {
      const init = node.initializer;
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) fromFunction(init);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

interface PropsType {
  members: ts.TypeElement[];
  decls: Decls;
}

/** Declarations of the extra files first, so the component's own file wins on a name clash. */
function declsWith(source: ts.SourceFile, typeSources: string[] = []): Decls {
  const decls: Decls = new Map();
  typeSources.forEach((text, index) => {
    collectDecls(ts.createSourceFile(`types-${index}.tsx`, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), decls);
  });
  return collectDecls(source, decls);
}

function reactPropsType(sourceText: string, componentName: string | undefined, typeSources?: string[]): PropsType | undefined {
  const source = ts.createSourceFile("component.tsx", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const decls = declsWith(source, typeSources);
  const candidates: Array<ts.TypeNode | undefined> = [];
  if (componentName) {
    candidates.push(firstParamType(source, componentName));
    const named = decls.get(`${componentName}Props`);
    if (named) candidates.push(ts.factory.createTypeReferenceNode(named.name.text));
  }
  for (const [name] of collectDecls(source)) {
    if (/Props$/.test(name)) candidates.push(ts.factory.createTypeReferenceNode(name));
  }
  for (const candidate of candidates) {
    const members = membersOf(candidate, decls, 0);
    if (members.length > 0) return { members, decls };
  }
  return undefined;
}

function namesOf(type: PropsType | undefined): string[] {
  return (type?.members ?? []).map(memberName).filter((name): name is string => Boolean(name));
}

/** React: generic props plus plain boolean metadata for component adapters. */
export function synthesizeReactPropsCore(
  sourceText: string,
  componentName: string | undefined,
  ctx: HostPropsContext,
  options: HostPropsCoreOptions = {},
): ParsedHostProps | undefined {
  const type = reactPropsType(sourceText, componentName, options.typeSources);
  if (!type) return undefined;
  const booleanProps = type.members
    .filter((member) => ts.isPropertySignature(member) && member.type?.kind === ts.SyntaxKind.BooleanKeyword)
    .map(memberName)
    .filter((name): name is string => name !== undefined);
  return {
    spec: specFromMembers(type.members, { decls: type.decls, ctx, component: componentName ?? "", localAssets: options.localAssets }),
    booleanProps,
  };
}

/** Every prop name the React component's props type declares. */
export function reactPropNames(sourceText: string, componentName: string | undefined, typeSources?: string[]): string[] {
  return namesOf(reactPropsType(sourceText, componentName, typeSources));
}

function vuePropsType(scriptText: string): PropsType | undefined {
  const source = ts.createSourceFile("component.ts", scriptText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const decls = collectDecls(source);
  let typeArg: ts.TypeNode | undefined;
  const visit = (node: ts.Node): void => {
    if (typeArg) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "defineProps") {
      typeArg = node.typeArguments?.[0];
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const members = membersOf(typeArg, decls, 0);
  return members.length > 0 ? { members, decls } : undefined;
}

/** Vue: props from `defineProps<...>()` (optionally inside `withDefaults`). */
export function synthesizeVuePropsCore(scriptText: string, ctx: HostPropsContext, options: HostPropsCoreOptions = {}): HostPropsSpec {
  const type = vuePropsType(scriptText);
  if (!type) return { props: {}, callbacks: [], controlled: [] };
  return specFromMembers(type.members, { decls: type.decls, ctx, localAssets: options.localAssets });
}

/** Every prop name the Vue component's `defineProps` type declares. */
export function vuePropNames(scriptText: string): string[] {
  return namesOf(vuePropsType(scriptText));
}
