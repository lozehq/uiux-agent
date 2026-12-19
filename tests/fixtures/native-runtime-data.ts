/** Deterministic JSON subset of the native contracts; no generated business state. */
interface ChatBaseline {
  conversations: Array<{ id: string; title: string; updatedAt: string }>;
  activeId: string;
  title: string;
  model: string;
  messages: Array<{ id: string; role: "user" | "assistant"; content: string; at: string }>;
  starters: Array<{ id: string; title: string; prompt?: string }>;
  context: { limit: number; segments: Array<{ id: string; label: string; tokens: number }> };
  user: { name: string };
}

export const chatBaseline = {
  conversations: [{ id: "chat-1", title: "Baseline", updatedAt: "2026-11-27T10:00:00.000Z" }],
  activeId: "chat-1", title: "Baseline", model: "Demo model",
  messages: [{ id: "msg-1", role: "user", content: "Local fixture only", at: "2026-11-27T10:00:00.000Z" }],
  starters: [], context: { limit: 8192, segments: [{ id: "input", label: "Input", tokens: 16 }] },
  user: { name: "Tester" },
} satisfies ChatBaseline;

export const taskRowsBaseline = {
  variant: "Default",
  tasks: [
    { id: "task-1", title: "Review local fixture", status: "queued", note: "No task execution has been requested." },
    { id: "task-2", title: "Prepare local fixture", status: "queued", note: "This is sample data, not backend progress." },
  ],
} satisfies {
  variant: "Default" | "Compact";
  tasks: Array<{ id: string; title: string; status: "queued" | "running" | "completed" | "failed"; note: string }>;
};
