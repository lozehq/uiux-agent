import { describe, expect, it } from "vitest";
import { synthesizeReactProps } from "../packages/composer/src/plane-b/host-props.js";
import { prepareHostStack, type HostPrepareInput } from "../packages/composer/src/plane-b/host-runtime.js";

// Contract excerpts only: no dependency on the private style-library checkout.
const chatTypes = `
  export interface Conversation { id: string; title: string; updatedAt: string }
  export interface ThreadMessage { id: string; role: "user" | "assistant"; content: React.ReactNode; at: string }
  export interface ContextSegment { id: string; label: string; tokens: number }
  export interface PromptSuggestion { id: string; title: string; prompt?: string }
`;
const chatSource = `
  export interface AIChatData {
    conversations: Conversation[]; activeId?: string; title: string; model: string;
    messages: ThreadMessage[]; starters: PromptSuggestion[];
    context: { limit: number; segments: ContextSegment[] }; user: { name: string };
  }
  export interface AIChatProps {
    data: AIChatData; onSend?: (text: string) => void;
    onSelectConversation?: (conversation: Conversation) => void; onNewChat?: () => void;
  }
  export function AIChat(props: AIChatProps) { return null; }
`;
const taskSource = `
  export interface TaskRow { id: string; title: string; detail?: string; status: "queued" | "running" | "completed" | "failed"; note?: string }
  export interface TaskRowsProps { tasks: TaskRow[]; variant?: "Default" | "Compact" }
  export function TaskRows(props: TaskRowsProps) { return null; }
`;
const ctx = { title: "Review workspace", summary: "Review the page layout.", cjk: false };

interface ChatData {
  conversations: Array<{ id: string; title: string; updatedAt: string }>;
  activeId: string;
  title: string;
  model: string;
  messages: Array<{ id: string; role: string; content: string; at: string }>;
  context: { limit: number; segments: Array<{ tokens: number }> };
}
interface TaskData { id: string; title: string; status: string; note: string }

function chat(context = ctx) {
  return synthesizeReactProps(chatSource, "AIChat", context, {
    componentId: "tuffui/ai-chat", typeSources: [chatTypes],
  });
}
function tasks(context = ctx, variant?: string) {
  return synthesizeReactProps(taskSource, "TaskRows", { ...context, ...(variant ? { variant } : {}) }, {
    componentId: "spectrumui/task-rows",
  });
}

function prepareChat(examples: Array<{ title: string; code: string }> = []) {
  const componentId = "tuffui/ai-chat";
  return prepareHostStack({
    nodes: [{ nodeId: "chat", componentId, region: "main", strategy: "reuse", title: ctx.title }],
    contracts: new Map([[componentId, { id: componentId, name: "AIChat", category: "ai-chat", framework: "react-tsx" }]]),
    closure: {
      components: [{
        id: componentId, entryFile: "AIChat.tsx", exports: ["AIChat"], internalDeps: [], externalDeps: {},
        provenance: { originType: "open-source-curated", sourceRepo: "tuffui", license: "MIT" },
        sourceFiles: [{ relativePath: "AIChat.tsx", content: chatSource + chatTypes }], examples,
      }],
      sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [],
    },
    pageTitle: ctx.title, pageSummary: ctx.summary, lang: "en",
  } as unknown as HostPrepareInput);
}

describe("native sample props", () => {
  it("provides readable message content including an explicit sample disclaimer", () => {
    const data = chat().props.data as ChatData;
    expect(data.messages.length).toBeGreaterThan(0);
    expect(data.messages.every(message => typeof message.content === "string" && message.content.trim().length > 0)).toBe(true);
    expect(data.messages.some(message => /sample/i.test(message.content))).toBe(true);
    expect(data.messages.some(message => message.role === "assistant")).toBe(true);
  });

  it("supplies ISO dates that the native conversation and thread can format", () => {
    const data = chat().props.data as ChatData;
    const dates = [...data.conversations.map(conversation => conversation.updatedAt), ...data.messages.map(message => message.at)];
    expect(dates.length).toBeGreaterThan(0);
    for (const date of dates) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Number.isFinite(Date.parse(date))).toBe(true);
    }
  });

  it("binds the active conversation to the supplied section title", () => {
    const data = chat().props.data as ChatData;
    expect(data.title).toBe(ctx.title);
    expect(data.conversations.find(conversation => conversation.id === data.activeId)?.title).toBe(ctx.title);
    expect(data.model).toMatch(/demo/i);
  });

  it("keeps sample context usage within its capacity", () => {
    const { context } = chat().props.data as ChatData;
    const used = context.segments.reduce((sum, segment) => sum + segment.tokens, 0);
    expect(used).toBeGreaterThan(0);
    expect(context.limit).toBeGreaterThan(used);
  });

  it("gives queued tasks notes so native expansion has meaningful content", () => {
    const data = tasks().props.tasks as TaskData[];
    expect(data.length).toBeGreaterThan(0);
    expect(new Set(data.map(task => task.id)).size).toBe(data.length);
    for (const task of data) {
      expect(task.status).toBe("queued");
      expect(task.note).toMatch(/sample/i);
      expect(task.note).toMatch(/no.*execution|not.*execut/i);
    }
  });

  it("uses Chinese copy for Chinese pages without claiming live execution", () => {
    const chinese = { title: "设计工作台", summary: "评审页面布局。", cjk: true };
    const data = chat(chinese).props.data as ChatData;
    expect(data.title).toBe(chinese.title);
    expect(data.messages.some(message => /示例/.test(message.content))).toBe(true);
    const rows = tasks(chinese).props.tasks as TaskData[];
    expect(rows.every(task => /示例/.test(task.note) && /未.*执行/.test(task.note))).toBe(true);
  });

  it("retains explicit variants and action callbacks", () => {
    expect(tasks(ctx, "Compact").props.variant).toBe("Compact");
    expect(tasks().props).not.toHaveProperty("variant");
    expect(chat().callbacks).toEqual(["onSend", "onSelectConversation", "onNewChat"]);
    expect(chat().props).not.toHaveProperty("onSend");
  });

  it("does not apply asset-specific data by component name alone", () => {
    const generic = synthesizeReactProps(chatSource, "AIChat", ctx, {
      componentId: "other/ai-chat", typeSources: [chatTypes],
    });
    const data = generic.props.data as ChatData;
    expect(data.messages[0]).not.toHaveProperty("content");
    expect(data.context.limit).toBe(1);
    const genericTasks = synthesizeReactProps(taskSource, "TaskRows", ctx, { componentId: "other/task-rows" });
    expect((genericTasks.props.tasks as TaskData[])[0]).not.toHaveProperty("note");
  });

  it("creates independent data for separate mounting requests", () => {
    const first = chat().props.data as ChatData;
    first.messages[0]!.content = "Changed by first consumer";
    first.context.segments[0]!.tokens = 999999;
    const next = chat().props.data as ChatData;
    expect(next.messages[0]!.content).not.toBe("Changed by first consumer");
    expect(next.context.segments[0]!.tokens).not.toBe(999999);
    const firstTasks = tasks().props.tasks as TaskData[];
    firstTasks[0]!.status = "completed";
    expect((tasks().props.tasks as TaskData[])[0]!.status).toBe("queued");
  });

  it("carries sample data into native preparation when no author demo exists", () => {
    const prepared = prepareChat();
    expect(prepared.fallbacks).toEqual([]);
    const mount = prepared.mounts.get("chat")!;
    const data = mount.spec.props.data as ChatData;
    expect(data.title).toBe(ctx.title);
    expect(data.messages.every(message => typeof message.content === "string")).toBe(true);
    expect(mount.content).toBe("placeholder");
  });

  it("keeps author demo data ahead of sample props", () => {
    const prepared = prepareChat([{ title: "Authored data", code: `<AIChat data={{
      title: "Author example", model: "Author model", activeId: "author-chat",
      conversations: [{ id: "author-chat", title: "Author example", updatedAt: "2026-01-01T10:00:00.000Z" }],
      messages: [{ id: "author-message", role: "user", content: "Authored message", at: "2026-01-01T10:00:00.000Z" }],
      starters: [], context: { limit: 4096, segments: [{ id: "input", label: "Input", tokens: 10 }] }, user: { name: "Author" }
    }} />` }]);
    expect(prepared.fallbacks).toEqual([]);
    const mount = prepared.mounts.get("chat")!;
    const data = mount.spec.props.data as ChatData;
    expect(data.title).toBe("Author example");
    expect(data.messages[0]!.content).toBe("Authored message");
    expect(mount.content).toBe("demo");
  });
});
