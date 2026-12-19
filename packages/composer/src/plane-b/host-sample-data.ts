import type { HostPropsContext } from "./host-props-types.js";

/** Explicit preview sample data for two native contracts, not live business state. */
export function nativeSampleProps(componentId: string | undefined, ctx: HostPropsContext): Record<string, unknown> {
  switch (componentId) {
    case "tuffui/ai-chat": {
      // Fixed sample dates keep previews reproducible; they are not activity timestamps.
      const at = "2026-01-01T10:00:00.000Z";
      const answeredAt = "2026-01-01T10:01:00.000Z";
      return {
        data: {
          conversations: [{ id: "sample-chat", title: ctx.title, updatedAt: answeredAt }],
          activeId: "sample-chat",
          title: ctx.title,
          model: ctx.cjk ? "示例模型" : "Demo model",
          messages: [
            {
              id: "sample-request", role: "user", at,
              content: `${ctx.cjk ? "示例需求" : "Sample request"}: ${ctx.summary}`,
            },
            {
              id: "sample-answer", role: "assistant", at: answeredAt,
              content: ctx.cjk
                ? "这是用于预览布局的示例对话，尚未连接模型服务，也未执行任何任务。"
                : "This sample conversation previews the layout. No model service is connected and no task has been executed.",
            },
          ],
          starters: [],
          context: {
            limit: 8192,
            segments: [
              { id: "sample-instructions", label: ctx.cjk ? "示例指令" : "Sample instructions", tokens: 128 },
              { id: "sample-messages", label: ctx.cjk ? "示例消息" : "Sample messages", tokens: 256 },
            ],
          },
          user: { name: ctx.cjk ? "示例用户" : "Sample user" },
        },
      };
    }
    case "spectrumui/task-rows": {
      const titles = ctx.cjk
        ? ["梳理页面需求", "评审界面布局", "准备交付检查"]
        : ["Outline page requirements", "Review the page layout", "Prepare delivery checks"];
      const details = ctx.cjk
        ? ["明确页面目标与内容。", "检查各区域的排列与可读性。", "核对页面内容和交互。"]
        : ["Define the page goal and content.", "Check section placement and readability.", "Check page content and interactions."];
      const disclaimer = ctx.cjk
        ? "这是示例任务，未提交执行，也不表示后端进度。"
        : "This is a sample task. No execution has been requested; it does not represent backend progress.";
      return {
        tasks: titles.map((title, index) => ({
          id: `sample-task-${index + 1}`, title, status: "queued",
          note: `${details[index]} ${disclaimer}`,
        })),
      };
    }
    default:
      return {};
  }
}
