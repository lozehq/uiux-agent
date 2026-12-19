/**
 * Preserve PromptKit's native useChat state and message rendering while
 * keeping the two reviewed preview transports entirely inside their iframe.
 */
const reviewedTransports = new Map([
  ["/vault/promptkit/chatbot/chatbot.tsx", "/api/primitives/chatbot"],
  ["/vault/promptkit/tool-calling/tool-calling.tsx", "/api/primitives/tool-calling"],
]);

const localTransport = `{
  async sendMessages({ abortSignal }) {
    abortSignal?.throwIfAborted();
    return new ReadableStream({
      start(controller) {
        if (abortSignal?.aborted) {
          controller.error(abortSignal.reason);
          return;
        }
        const id = "preview-text";
        controller.enqueue({ type: "start" });
        controller.enqueue({ type: "start-step" });
        controller.enqueue({ type: "text-start", id });
        controller.enqueue({
          type: "text-delta",
          id,
          delta: "Local preview response. No backend is connected.",
        });
        controller.enqueue({ type: "text-end", id });
        controller.enqueue({ type: "finish-step" });
        controller.enqueue({ type: "finish", finishReason: "stop" });
        controller.close();
      },
    });
  },
  async reconnectToStream() {
    return null;
  },
}`;

export function adaptPromptKitTransport(virtualPath: string, content: string): string {
  const endpoint = reviewedTransports.get(virtualPath);
  if (!endpoint) return content;

  const normalized = content.replaceAll("\r\n", "\n");
  const original = `new DefaultChatTransport({
      api: "${endpoint}",
    })`;
  const start = normalized.indexOf(original);
  if (start < 0 || start !== normalized.lastIndexOf(original)) {
    throw new Error("PromptKit preview requires the reviewed local chat transport.");
  }

  const adapted = normalized.slice(0, start) + localTransport +
    normalized.slice(start + original.length);
  if (adapted.includes(endpoint) || adapted.includes("new DefaultChatTransport(")) {
    throw new Error("PromptKit preview contains an unexpected backend transport.");
  }
  return adapted;
}
