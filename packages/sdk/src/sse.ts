/** One dispatched Server-Sent Events message (WHATWG HTML "event stream" format). */
export interface SseMessage {
  id?: string;
  event?: string;
  data: string;
  retry?: number;
}

/**
 * Minimal event-stream parser over a fetch body. It follows the spec's field
 * rules (data/event/id/retry, `:` comments, CRLF/CR/LF line ends) and yields a
 * message per blank line. Blocks that only set `retry` are yielded with empty
 * `data` and no `event` so callers can honour the reconnect delay.
 */
export async function* parseSseStream(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let data: string[] = [];
  let event: string | undefined;
  let id: string | undefined;
  let retry: number | undefined;
  let hasFields = false;

  const takeMessage = (): SseMessage | undefined => {
    if (!hasFields) return undefined;
    const message: SseMessage = {
      data: data.join("\n"),
      ...(event !== undefined ? { event } : {}),
      ...(id !== undefined ? { id } : {}),
      ...(retry !== undefined ? { retry } : {}),
    };
    data = [];
    event = undefined;
    id = undefined;
    retry = undefined;
    hasFields = false;
    return message;
  };

  const handleLine = (line: string): SseMessage | undefined => {
    if (line === "") return takeMessage();
    if (line.startsWith(":")) return undefined;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") {
      data.push(value);
      hasFields = true;
    } else if (field === "event") {
      event = value;
      hasFields = true;
    } else if (field === "id") {
      if (!value.includes("\0")) {
        id = value;
        hasFields = true;
      }
    } else if (field === "retry") {
      if (/^\d+$/.test(value)) {
        retry = Number(value);
        hasFields = true;
      }
    }
    return undefined;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let match: RegExpExecArray | null;
      const lineEnd = /\r\n|\r|\n/g;
      let consumed = 0;
      while ((match = lineEnd.exec(buffer)) !== null) {
        // A trailing CR may be the first half of CRLF split across chunks.
        if (match[0] === "\r" && match.index === buffer.length - 1 && !done) break;
        const message = handleLine(buffer.slice(consumed, match.index));
        consumed = match.index + match[0].length;
        if (message) yield message;
      }
      buffer = buffer.slice(consumed);
      if (done) return;
    }
  } finally {
    // Closes the connection when the caller stops early (break / terminal event).
    await reader.cancel().catch(() => undefined);
  }
}
