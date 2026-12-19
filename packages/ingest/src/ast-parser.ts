import path from "node:path";
import type {
  ComponentFramework,
  MotionProfile,
  PropContract,
  SlotContract,
  StyleSystem,
} from "@uiux-agent/schema";
import { Project, SyntaxKind, type InterfaceDeclaration, type TypeAliasDeclaration } from "ts-morph";

export interface AstExtractionResult {
  componentName: string;
  framework: ComponentFramework;
  styleSystem: StyleSystem;
  exports: string[];
  propsContract: PropContract[];
  events: string[];
  slots: SlotContract[];
  internalDeps: string[];
  externalDeps: Record<string, string>;
  designTokenRefs: string[];
  motionProfile: MotionProfile;
  detectedInteractions: string[];
  variants: string[];
}

const CSS_VAR_REGEX = /var\((--[a-zA-Z0-9_-]+)\)/g;
const INTERACTION_PATTERNS: Array<{ pattern: RegExp; primitive: string }> = [
  { pattern: /onPointerMove|onMouseMove|clientX|getBoundingClientRect/, primitive: "pointer-tracking" },
  { pattern: /onKeyDown|ArrowDown|ArrowUp|Escape|Meta\+K|ctrlKey|metaKey/, primitive: "keyboard-navigation" },
  { pattern: /draggable|onDragStart|onDrop|onPointerDown/, primitive: "drag-and-drop" },
  { pattern: /IntersectionObserver|useScroll|scrollY/, primitive: "scroll-linked" },
  { pattern: /prefers-reduced-motion/, primitive: "reduced-motion-aware" },
  { pattern: /aria-expanded|aria-selected|role="dialog"|role="listbox"/, primitive: "accessible-aria" },
  { pattern: /spring|cubic-bezier|keyframes|transition/, primitive: "fluid-motion" },
  { pattern: /filter|search|fuzzy|toLowerCase\(\)\.includes/, primitive: "instant-filter" },
];

function normalizeToPosix(p: string): string {
  return p.replaceAll("\\", "/");
}

function resolveRelativeDep(
  entryRelPath: string,
  specifier: string,
  knownFiles: Set<string>,
): string {
  const entryDir = path.posix.dirname(normalizeToPosix(entryRelPath));
  const rawJoined = path.posix.normalize(path.posix.join(entryDir, specifier));

  const candidates = [
    rawJoined,
    `${rawJoined}.ts`,
    `${rawJoined}.tsx`,
    `${rawJoined}.js`,
    `${rawJoined}.jsx`,
    `${rawJoined}.css`,
    `${rawJoined}/index.ts`,
    `${rawJoined}/index.tsx`,
  ];

  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }
  return rawJoined;
}

function getPackageNameFromSpecifier(specifier: string): string {
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0] ?? specifier;
}

function extractVariantUnionValues(typeText: string): string[] {
  const matches = typeText.match(/["']([a-zA-Z0-9_-]+)["']/g);
  if (!matches) return [];
  return Array.from(new Set(matches.map((m) => m.slice(1, -1))));
}

function extractPropsFromInterface(
  iface: InterfaceDeclaration,
): { props: PropContract[]; variants: string[] } {
  const props: PropContract[] = [];
  const variants: string[] = [];

  for (const prop of iface.getProperties()) {
    const name = prop.getName().replaceAll('"', "").replaceAll("'", "");
    const typeNode = prop.getTypeNode();
    const typeText = typeNode ? typeNode.getText().trim() : prop.getType().getText();
    const required = !prop.hasQuestionToken();
    const jsDocs = prop.getJsDocs();
    const description = jsDocs
      .map((doc) => doc.getDescription().trim())
      .filter(Boolean)
      .join(" ");

    if (/variant|size|tone|theme|mode|layout/i.test(name)) {
      variants.push(...extractVariantUnionValues(typeText));
    }

    props.push({
      name,
      type: typeText,
      required,
      ...(description ? { description } : {}),
    });
  }

  return { props, variants };
}

function extractPropsFromTypeAlias(
  alias: TypeAliasDeclaration,
): { props: PropContract[]; variants: string[] } {
  const props: PropContract[] = [];
  const variants: string[] = [];
  const typeNode = alias.getTypeNode();
  if (!typeNode || typeNode.getKind() !== SyntaxKind.TypeLiteral) {
    return { props, variants };
  }

  const members = typeNode.asKindOrThrow(SyntaxKind.TypeLiteral).getProperties();
  for (const prop of members) {
    const name = prop.getName().replaceAll('"', "").replaceAll("'", "");
    const propTypeNode = prop.getTypeNode();
    const typeText = propTypeNode ? propTypeNode.getText().trim() : "unknown";
    const required = !prop.hasQuestionToken();
    const description = prop
      .getJsDocs()
      .map((doc) => doc.getDescription().trim())
      .filter(Boolean)
      .join(" ");

    if (/variant|size|tone|theme|mode|layout/i.test(name)) {
      variants.push(...extractVariantUnionValues(typeText));
    }

    props.push({
      name,
      type: typeText,
      required,
      ...(description ? { description } : {}),
    });
  }

  return { props, variants };
}

export function extractReactTsxAst(params: {
  entryRelPath: string;
  content: string;
  companionCss?: string;
  knownFiles: Set<string>;
}): AstExtractionResult {
  const { entryRelPath, content, companionCss = "", knownFiles } = params;

  const project = new Project({
    useInMemoryFileSystem: true,
    compilerOptions: {
      jsx: 4, // ReactJSX
      target: 99, // ESNext
      module: 99,
      allowJs: true,
    },
  });

  const sourceFile = project.createSourceFile(entryRelPath, content);

  // 1. Exports
  const exportsSet = new Set<string>();
  for (const [exportName] of sourceFile.getExportedDeclarations()) {
    exportsSet.add(exportName);
  }
  const exports = Array.from(exportsSet);
  const fileStem = path.posix.basename(
    normalizeToPosix(entryRelPath),
    path.posix.extname(entryRelPath),
  );
  const componentName =
    exports.find((e) => e !== "default" && /^[A-Z]/.test(e)) ?? fileStem;

  // 2. Imports -> internalDeps & externalDeps
  const internalDeps = new Set<string>();
  const externalDeps: Record<string, string> = {};

  for (const imp of sourceFile.getImportDeclarations()) {
    const specifier = imp.getModuleSpecifierValue();
    if (specifier.startsWith(".")) {
      internalDeps.add(resolveRelativeDep(entryRelPath, specifier, knownFiles));
    } else if (!specifier.startsWith("node:")) {
      const pkg = getPackageNameFromSpecifier(specifier);
      externalDeps[pkg] = "latest";
    }
  }

  // 3. Props extraction (prefer *Props interface/type)
  let propsContract: PropContract[] = [];
  const variantSet = new Set<string>();

  const interfaces = sourceFile.getInterfaces();
  const primaryInterface =
    interfaces.find((i) => i.getName() === `${componentName}Props`) ??
    interfaces.find((i) => i.getName().endsWith("Props")) ??
    interfaces[0];

  if (primaryInterface) {
    const extracted = extractPropsFromInterface(primaryInterface);
    propsContract = extracted.props;
    for (const v of extracted.variants) variantSet.add(v);
  } else {
    const aliases = sourceFile.getTypeAliases();
    const primaryAlias =
      aliases.find((t) => t.getName() === `${componentName}Props`) ??
      aliases.find((t) => t.getName().endsWith("Props"));
    if (primaryAlias) {
      const extracted = extractPropsFromTypeAlias(primaryAlias);
      propsContract = extracted.props;
      for (const v of extracted.variants) variantSet.add(v);
    }
  }

  // 4. Events & Slots derived from Props
  const events: string[] = [];
  const slots: SlotContract[] = [];

  for (const p of propsContract) {
    if (/^on[A-Z]/.test(p.name)) {
      events.push(p.name);
    }
    if (
      p.name === "children" ||
      /ReactNode|ReactElement|JSX\.Element/.test(p.type) ||
      /^render[A-Z]/.test(p.name)
    ) {
      slots.push({
        name: p.name,
        accepts: p.type,
        ...(p.description ? { description: p.description } : {}),
      });
    }
  }

  // 5. Design Token refs (`var(--...)`)
  const combinedText = `${content}\n${companionCss}`;
  const tokenRefs = new Set<string>();
  for (const match of combinedText.matchAll(CSS_VAR_REGEX)) {
    if (match[1]) tokenRefs.add(match[1]);
  }

  // 6. Style System detection
  let styleSystem: StyleSystem = "tailwind";
  const hasCssModuleImport = Array.from(internalDeps).some((d) =>
    d.endsWith(".module.css"),
  );
  const hasScssImport = Array.from(internalDeps).some((d) => d.endsWith(".scss"));
  if (hasCssModuleImport) {
    styleSystem = "css-modules";
  } else if (hasScssImport) {
    styleSystem = "scss";
  } else if (
    !/className\s*=/.test(content) &&
    /style\s*=\s*\{\{/.test(content)
  ) {
    styleSystem = "inline-tokens";
  } else if (
    companionCss.trim().length > 0 &&
    !/\b(flex|grid|rounded-|px-|py-|text-|bg-)/.test(content)
  ) {
    styleSystem = "vanilla-css";
  }

  // 7. Motion profile & interaction heuristics
  let library: MotionProfile["library"] = "none";
  if ("framer-motion" in externalDeps) {
    library = "framer-motion";
  } else if ("motion" in externalDeps) {
    library = "motion";
  } else if ("gsap" in externalDeps) {
    library = "gsap";
  } else if ("three" in externalDeps || /getContext\(["']webgl/.test(content)) {
    library = "webgl";
  } else if (
    /transition|@keyframes|animate-|transform|requestAnimationFrame/.test(
      combinedText,
    )
  ) {
    library = "css";
  }

  const detectedInteractions: string[] = [];
  for (const item of INTERACTION_PATTERNS) {
    if (item.pattern.test(combinedText)) {
      detectedInteractions.push(item.primitive);
    }
  }

  const intensity: MotionProfile["intensity"] =
    library === "webgl" || library === "gsap" || detectedInteractions.length >= 4
      ? "kinetic"
      : library !== "none"
        ? "expressive"
        : "subtle";

  return {
    componentName,
    framework: "react-tsx",
    styleSystem,
    exports,
    propsContract,
    events,
    slots,
    internalDeps: Array.from(internalDeps),
    externalDeps,
    designTokenRefs: Array.from(tokenRefs).sort(),
    motionProfile: {
      library,
      intensity,
      supportsReducedMotion: /prefers-reduced-motion|useReducedMotion/.test(
        combinedText,
      ),
    },
    detectedInteractions,
    variants: Array.from(variantSet),
  };
}
