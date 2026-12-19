import ts from "typescript";

function staticString(
  expression: ts.Expression,
  constants: ReadonlyMap<string, string>,
  seen = new Set<string>(),
): string | undefined {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return expression.text;
  }
  if (ts.isParenthesizedExpression(expression)) {
    return staticString(expression.expression, constants, seen);
  }
  if (ts.isIdentifier(expression)) {
    if (seen.has(expression.text)) return undefined;
    seen.add(expression.text);
    return constants.get(expression.text);
  }
  if (ts.isTemplateExpression(expression)) {
    let value = expression.head.text;
    for (const span of expression.templateSpans) {
      const part = staticString(span.expression, constants, seen);
      if (part === undefined) return undefined;
      value += part + span.literal.text;
    }
    return value;
  }
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(expression.left, constants, seen);
    const right = staticString(expression.right, constants, seen);
    return left !== undefined && right !== undefined ? left + right : undefined;
  }
  return undefined;
}

function collectBindingCounts(source: ts.SourceFile): Map<string, number> {
  const bindingCounts = new Map<string, number>();
  const countBindings = (node: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name)
    ) {
      bindingCounts.set(node.name.text, (bindingCounts.get(node.name.text) ?? 0) + 1);
    }
    ts.forEachChild(node, countBindings);
  };
  countBindings(source);
  return bindingCounts;
}

function resolveSingleStaticLiteral(
  expression: ts.Expression,
  constInitializers: ReadonlyMap<string, ts.Expression>,
  seen = new Set<string>(),
): ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | undefined {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return expression;
  }
  if (ts.isParenthesizedExpression(expression)) {
    return resolveSingleStaticLiteral(expression.expression, constInitializers, seen);
  }
  if (ts.isIdentifier(expression)) {
    if (seen.has(expression.text)) return undefined;
    seen.add(expression.text);
    const initializer = constInitializers.get(expression.text);
    return initializer ? resolveSingleStaticLiteral(initializer, constInitializers, seen) : undefined;
  }
  return undefined;
}

function serializeJsStringLiteral(value: string): string {
  return JSON.stringify(value)
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function hasParseDiagnostics(source: ts.SourceFile): boolean {
  const diagnostics = (
    source as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }
  ).parseDiagnostics;
  return Boolean(diagnostics && diagnostics.length > 0);
}

/** Return only HTML strings that are statically assigned to an innerHTML property. */
export function extractRenderedHtml(sourceText: string): string[] {
  const source = ts.createSourceFile("synthesized-ui.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const bindingCounts = collectBindingCounts(source);

  const constants = new Map<string, string>();
  const collectConstants = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      bindingCounts.get(node.name.text) === 1 &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      const value = staticString(node.initializer, constants);
      if (value !== undefined) constants.set(node.name.text, value);
    }
    ts.forEachChild(node, collectConstants);
  };
  collectConstants(source);

  const rendered: string[] = [];
  const collectAssignments = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "innerHTML"
    ) {
      const html = staticString(node.right, constants);
      if (html !== undefined) rendered.push(html);
    }
    ts.forEachChild(node, collectAssignments);
  };
  collectAssignments(source);
  return rendered;
}

export interface JsxNodeFragment {
  text: string;
  start: number;
  end: number;
}

export type FragmentReplaceResult =
  | {
      ok: true;
      sourceText: string;
      previousFragment: string;
      nextFragment: string;
    }
  | {
      ok: false;
      error: string;
    };

function jsxNodeId(opening: ts.JsxOpeningLikeElement): string | undefined {
  for (const attribute of opening.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== "data-uiux-node") continue;
    if (attribute.initializer && ts.isStringLiteral(attribute.initializer)) return attribute.initializer.text;
    if (attribute.initializer && ts.isJsxExpression(attribute.initializer)) {
      const expression = attribute.initializer.expression;
      if (expression && ts.isStringLiteral(expression)) return expression.text;
    }
  }
  return undefined;
}

export function extractJsxNodeFragments(sourceText: string): Map<string, JsxNodeFragment[]> {
  const source = ts.createSourceFile("specialized-export.tsx", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fragments = new Map<string, JsxNodeFragment[]>();
  const visit = (node: ts.Node): void => {
    let opening: ts.JsxOpeningLikeElement | undefined;
    if (ts.isJsxElement(node)) opening = node.openingElement;
    else if (ts.isJsxSelfClosingElement(node)) opening = node;
    if (opening) {
      const nodeId = jsxNodeId(opening);
      if (nodeId) {
        const values = fragments.get(nodeId) ?? [];
        values.push({ text: sourceText.slice(node.getStart(source), node.end), start: node.getStart(source), end: node.end });
        fragments.set(nodeId, values);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return fragments;
}

export function maskJsxTarget(sourceText: string, targetNodeId: string): string | undefined {
  const target = extractJsxNodeFragments(sourceText).get(targetNodeId);
  if (target?.length !== 1) return undefined;
  const fragment = target[0]!;
  return sourceText.slice(0, fragment.start) + '<div data-uiux-node="__UIUX_TARGET_NODE__" />' + sourceText.slice(fragment.end);
}

interface HtmlToken {
  start: number;
  end: number;
  text: string;
  tag: string;
  closing: boolean;
  selfClosing: boolean;
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function htmlTokens(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const pattern = /<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>/g;
  for (const match of html.matchAll(pattern)) {
    const text = match[0];
    if (text.startsWith("<!--") || text.startsWith("<!")) continue;
    const tag = /^<\/?\s*([a-zA-Z][\w:-]*)/.exec(text)?.[1]?.toLowerCase();
    if (!tag) continue;
    const closing = /^<\s*\//.test(text);
    tokens.push({
      start: match.index,
      end: match.index + text.length,
      text,
      tag,
      closing,
      selfClosing: /\/\s*>$/.test(text) || VOID_TAGS.has(tag),
    });
  }
  return tokens;
}

/** Normalize source while allowing only rendered HTML literals to differ. */
export function normalizeCodeOutsideRenderedHtml(sourceText: string): string {
  const source = ts.createSourceFile("synthesized-ui.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const renderedValues = new Set(extractRenderedHtml(sourceText));
  const replacements: Array<{ start: number; end: number }> = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      renderedValues.has(node.text)
    ) {
      replacements.push({ start: node.getStart(source), end: node.end });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  let normalized = sourceText;
  for (const range of replacements.sort((a, b) => b.start - a.start)) {
    normalized = normalized.slice(0, range.start) + '"__UIUX_RENDERED_HTML__"' + normalized.slice(range.end);
  }
  return normalized;
}

export function renderedHtmlWithMaskedTarget(sourceText: string, targetNodeId: string): string[] {
  const target = extractStaticNodeFragments(sourceText).get(targetNodeId)?.[0];
  if (!target) return [];
  return extractRenderedHtml(sourceText).map((html) => html.replace(target, "__UIUX_TARGET_NODE__"));
}

interface HtmlNodeSpan {
  nodeId: string;
  start: number;
  end: number;
  text: string;
}

function findHtmlNodeSpans(html: string): HtmlNodeSpan[] {
  const spans: HtmlNodeSpan[] = [];
  const tokens = htmlTokens(html);
  for (let i = 0; i < tokens.length; i++) {
    const opening = tokens[i]!;
    if (opening.closing) continue;
    const anchor = /\bdata-uiux-node\s*=\s*(["'])([\s\S]*?)\1/.exec(opening.text);
    const nodeId = anchor?.[2];
    if (!nodeId) continue;
    let end = opening.end;
    if (!opening.selfClosing) {
      let depth = 1;
      for (let j = i + 1; j < tokens.length; j++) {
        const token = tokens[j]!;
        if (token.tag !== opening.tag) continue;
        if (token.closing) depth -= 1;
        else if (!token.selfClosing) depth += 1;
        if (depth === 0) {
          end = token.end;
          break;
        }
      }
      if (depth !== 0) continue;
    }
    spans.push({ nodeId, start: opening.start, end, text: html.slice(opening.start, end) });
  }
  return spans;
}

/** Extract exact node fragments from rendered static HTML; comments cannot create anchors. */
export function extractStaticNodeFragments(sourceText: string): Map<string, string[]> {
  const fragments = new Map<string, string[]>();
  for (const html of extractRenderedHtml(sourceText)) {
    for (const span of findHtmlNodeSpans(html)) {
      const values = fragments.get(span.nodeId) ?? [];
      values.push(span.text);
      fragments.set(span.nodeId, values);
    }
  }
  return fragments;
}

/**
 * Atomically replace a single static HTML node fragment inside a static string or
 * template literal assigned to `innerHTML`, preserving all non-target markup and code.
 */
export function replaceStaticNodeFragment(
  sourceText: string,
  targetNodeId: string,
  replacementHtml: string,
): FragmentReplaceResult {
  const trimmed = replacementHtml.trim();
  if (!trimmed) {
    return { ok: false, error: "Replacement nodeHtml must not be empty." };
  }
  const candidateSpans = findHtmlNodeSpans(trimmed);
  if (candidateSpans.length !== 1) {
    return {
      ok: false,
      error: `Replacement nodeHtml must contain exactly one data-uiux-node element (found ${candidateSpans.length}).`,
    };
  }
  const candidateSpan = candidateSpans[0]!;
  if (candidateSpan.nodeId !== targetNodeId) {
    return {
      ok: false,
      error: `Replacement nodeHtml anchor "${candidateSpan.nodeId}" does not match targetNodeId "${targetNodeId}".`,
    };
  }
  if (candidateSpan.start !== 0 || candidateSpan.end !== trimmed.length) {
    return {
      ok: false,
      error: `Replacement nodeHtml must be a single balanced root HTML element for "${targetNodeId}" with no surrounding text, comments, or sibling elements.`,
    };
  }

  const previousMatches = extractStaticNodeFragments(sourceText).get(targetNodeId) ?? [];
  if (previousMatches.length !== 1) {
    return {
      ok: false,
      error: `Previous appModuleTs must contain exactly one static rendered fragment for "${targetNodeId}", found ${previousMatches.length}.`,
    };
  }

  const source = ts.createSourceFile("synthesized-ui.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const bindingCounts = collectBindingCounts(source);
  const constInitializers = new Map<string, ts.Expression>();
  const collectConstInitializers = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      bindingCounts.get(node.name.text) === 1 &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      constInitializers.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collectConstInitializers);
  };
  collectConstInitializers(source);

  const literalMatches: Array<{
    literal: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral;
    span: HtmlNodeSpan;
  }> = [];
  const collectAssignments = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "innerHTML"
    ) {
      const literal = resolveSingleStaticLiteral(node.right, constInitializers);
      if (literal) {
        for (const span of findHtmlNodeSpans(literal.text)) {
          if (span.nodeId === targetNodeId) {
            literalMatches.push({ literal, span });
          }
        }
      }
    }
    ts.forEachChild(node, collectAssignments);
  };
  collectAssignments(source);

  if (literalMatches.length !== 1) {
    return {
      ok: false,
      error: `Target node "${targetNodeId}" is not backed by a single static string or template literal assigned to innerHTML.`,
    };
  }

  const { literal, span } = literalMatches[0]!;
  if (trimmed === span.text) {
    return {
      ok: true,
      sourceText,
      previousFragment: span.text,
      nextFragment: trimmed,
    };
  }
  const updatedHtml = literal.text.slice(0, span.start) + trimmed + literal.text.slice(span.end);
  const updatedSource =
    sourceText.slice(0, literal.getStart(source)) +
    serializeJsStringLiteral(updatedHtml) +
    sourceText.slice(literal.end);

  return {
    ok: true,
    sourceText: updatedSource,
    previousFragment: span.text,
    nextFragment: trimmed,
  };
}

/**
 * Atomically replace a single JSX element carrying `data-uiux-node="<targetNodeId>"`
 * inside a specialized TSX export module while preserving all surrounding TSX verbatim.
 */
export function replaceJsxNodeFragment(
  sourceText: string,
  targetNodeId: string,
  replacementTsx: string,
): FragmentReplaceResult {
  const trimmed = replacementTsx.trim();
  if (!trimmed) {
    return { ok: false, error: "Replacement nodeTsx must not be empty." };
  }

  const existing = extractJsxNodeFragments(sourceText).get(targetNodeId) ?? [];
  if (existing.length !== 1) {
    return {
      ok: false,
      error: `Previous specializedPageTsx must contain exactly one JSX node for "${targetNodeId}", found ${existing.length}.`,
    };
  }

  const wrapped = `const __uiuxPatch = (${trimmed});`;
  const wrappedSource = ts.createSourceFile("node-patch.tsx", wrapped, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (hasParseDiagnostics(wrappedSource)) {
    return { ok: false, error: "Replacement nodeTsx contains invalid JSX/TSX syntax." };
  }

  const firstStatement = wrappedSource.statements.length === 1 ? wrappedSource.statements[0] : undefined;
  const declaration =
    firstStatement &&
    ts.isVariableStatement(firstStatement) &&
    firstStatement.declarationList.declarations.length === 1
      ? firstStatement.declarationList.declarations[0]
      : undefined;
  const init = declaration?.initializer;
  const jsxNode = init && ts.isParenthesizedExpression(init) ? init.expression : undefined;
  if (
    !jsxNode ||
    (!ts.isJsxElement(jsxNode) && !ts.isJsxSelfClosingElement(jsxNode)) ||
    wrapped.slice(jsxNode.getStart(wrappedSource), jsxNode.end) !== trimmed
  ) {
    return {
      ok: false,
      error: `Replacement nodeTsx must be a single JSX element for "${targetNodeId}" with no surrounding comments or extra tokens.`,
    };
  }

  const wrappedFragments = extractJsxNodeFragments(wrapped);
  let totalAnchors = 0;
  for (const list of wrappedFragments.values()) {
    totalAnchors += list.length;
  }
  const targetCandidate = wrappedFragments.get(targetNodeId);
  if (totalAnchors !== 1 || targetCandidate?.length !== 1 || targetCandidate[0]?.text !== trimmed) {
    return {
      ok: false,
      error: `Replacement nodeTsx must carry exactly one data-uiux-node="${targetNodeId}" anchor on its root element and no nested data-uiux-node anchors.`,
    };
  }

  const previous = existing[0]!;
  const updatedSource = sourceText.slice(0, previous.start) + trimmed + sourceText.slice(previous.end);
  const updatedAst = ts.createSourceFile("specialized-export.tsx", updatedSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (hasParseDiagnostics(updatedAst)) {
    return { ok: false, error: "Splicing replacement nodeTsx produced invalid TSX syntax." };
  }

  return {
    ok: true,
    sourceText: updatedSource,
    previousFragment: previous.text,
    nextFragment: trimmed,
  };
}
