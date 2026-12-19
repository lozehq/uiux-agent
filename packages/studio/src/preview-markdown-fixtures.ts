import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { localThreadSetup } from "./preview-ai-fixtures.js";

const code = 'const greeting: string = "Hello";\nconsole.log(greeting);';
const markdown = [
  "## Preview notes",
  "",
  "A **local** Markdown sample with `inline code`.",
  "",
  "```typescript",
  code,
  "```",
].join("\n");
const pluginMarkdown = markdown + "\n\n中文**强调**测试。\n\n$$E = mc^2$$\n\n```mermaid\nflowchart LR\n  A[Input] --> B[Preview]\n```";
const stage = `<div className="w-full min-w-0 overflow-auto" style={{ maxHeight: "82dvh", maxWidth: 760 }}><Component {...props} /></div>`;

const fixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "magicui/code-comparison": {
    exportName: "CodeComparison",
    props: {
      beforeCode: 'const greeting = "Before"; // [!code --]\nconsole.log(greeting);',
      afterCode: 'const greeting = "After"; // [!code ++]\nconsole.log(greeting); // [!code focus]',
      language: "typescript", filename: "greeting.ts", lightTheme: "github-light", darkTheme: "github-dark",
    },
    render: stage,
  },
  "beui/code-block": { exportName: "CodeBlock", props: { code, language: "typescript", status: "complete", filename: "greeting.ts" } },
  "beui/file-diff": {
    exportName: "FileDiff",
    props: { file: "greeting.ts", language: "typescript", defaultOpen: true, collapseOnComplete: false,
      lines: [
        { id: "before", type: "removed", oldLine: 1, content: 'const greeting = "Before";' },
        { id: "after", type: "added", newLine: 1, content: 'const greeting = "After";' },
        { id: "context", type: "context", oldLine: 2, newLine: 2, content: "console.log(greeting);" },
      ],
    },
  },
  "promptkit/code-block": {
    exportName: "CodeBlock", props: { code, language: "typescript" },
    render: `<Component><TargetMod.CodeBlockCode code={props.code} language={props.language} /></Component>`,
  },
  "promptkit/markdown": { exportName: "Markdown", props: { children: markdown }, render: stage },
  "promptkit/message": {
    exportName: "Message", props: { children: markdown },
    render: `<Component><TargetMod.MessageContent markdown>{props.children}</TargetMod.MessageContent></Component>`,
  },
  "ai-elements/message": {
    exportName: "Message", props: { from: "assistant", children: pluginMarkdown },
    render: `<div className="w-full min-w-0 overflow-auto" style={{ maxHeight: "82dvh" }}>
      <Component from={props.from}><TargetMod.MessageContent><TargetMod.MessageResponse>{props.children}</TargetMod.MessageResponse></TargetMod.MessageContent></Component>
    </div>`,
  },
  "ai-elements/reasoning": {
    exportName: "Reasoning", props: { defaultOpen: true, children: markdown },
    render: `<Component defaultOpen={props.defaultOpen}><TargetMod.ReasoningTrigger /><TargetMod.ReasoningContent>{props.children}</TargetMod.ReasoningContent></Component>`,
  },
  "promptkit/reasoning": {
    exportName: "Reasoning", props: { children: markdown },
    render: `<Component open><TargetMod.ReasoningTrigger>Review notes</TargetMod.ReasoningTrigger><TargetMod.ReasoningContent markdown>{props.children}</TargetMod.ReasoningContent></Component>`,
  },
  "watermelon/code": {
    exportName: "Code", props: { code },
    render: `<Component code={props.code}><TargetMod.CodeHeader>greeting.ts</TargetMod.CodeHeader><TargetMod.CodeBlock lang="typescript" /></Component>`,
  },
  "watermelon/code-tabs": {
    exportName: "CodeTabs", props: { codes: { "greeting.ts": code, "count.ts": "const count: number = 3;" }, lang: "typescript" },
  },
  "assistant-ui/elements-shiki-highlighter": {
    exportName: "SyntaxHighlighter", props: { code, language: "typescript", highlightLines: [1] }, render: stage,
  },
  "assistant-ui/shiki-highlighter": {
    exportName: "SyntaxHighlighter", props: { code, language: "typescript", highlightLines: [1] },
    setup: localThreadSetup,
    render: `<LocalThread><Component {...props} /></LocalThread>`,
  },
  "kibo-ui/code-block": {
    exportName: "CodeBlock", props: { defaultValue: "greeting.ts", data: [{ filename: "greeting.ts", language: "typescript", code }] },
    render: `<Component {...props}><TargetMod.CodeBlockBody>{item => <TargetMod.CodeBlockItem key={item.filename} value={item.filename}>
      <TargetMod.CodeBlockContent language={item.language}>{item.code}</TargetMod.CodeBlockContent>
    </TargetMod.CodeBlockItem>}</TargetMod.CodeBlockBody></Component>`,
  },
};

/** Only verified original IDs receive input/provider assembly; custom source keeps its own contract. */
export function getMarkdownPreviewFixture(
  detail: { id: string; sourceId: string; slug: string },
): ReactPreviewFixture | undefined {
  return detail.id === `${detail.sourceId}/${detail.slug}` && Object.hasOwn(fixtures, detail.id) ? fixtures[detail.id] : undefined;
}
