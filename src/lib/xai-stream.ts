export type XaiStream = {
  onFirstEvent?: () => void;
  onText: (delta: string) => void;
  onSearch: (active: boolean) => void;
  /** Tool-enabled rounds may need to wait for completion. Grok does not
   * guarantee an explicit final-answer phase on streamed message items. */
  requireFinalPhase?: boolean;
};

type Fields = Record<string, unknown>;
function object(value: unknown): value is Fields {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function answerMessage(item: Fields) {
  return item.type === "message" && (item.role == null || item.role === "assistant") &&
    (item.phase == null || item.phase === "final_answer");
}

/** A truncated function item must never reach the turn's mutation loop,
 * even if the outer response status says completed. */
export function validStreamOutput(output: unknown) {
  if (!Array.isArray(output) || !output.length) return false;
  const callIds = new Set<string>();
  return output.every(item => {
    if (!object(item) || typeof item.type !== "string") return false;
    if (item.type === "message") return Array.isArray(item.content) && item.content.every(object);
    if (item.type !== "function_call") return true;
    if ((item.status != null && item.status !== "completed") ||
        typeof item.call_id !== "string" || !item.call_id || callIds.has(item.call_id) ||
        typeof item.name !== "string" || !item.name || typeof item.arguments !== "string") return false;
    callIds.add(item.call_id);
    return object(JSON.parse(item.arguments));
  });
}

// https://docs.grok.com/developers/model-capabilities/text/streaming
// Decode bytes before parsing SSE lines. A UTF-8 character, a CRLF or even
// the final response can span transport chunks. Bound a never-terminated frame.
async function* events(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let scanned = 0;
  let name = "";
  let data = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Missing response.completed");
      buffer += decoder.decode(value, { stream: true });
      let start = 0;
      for (let i = scanned; i < buffer.length; i++) {
        const c = buffer[i];
        if (c !== "\n" && c !== "\r") continue;
        if (c === "\r" && i + 1 === buffer.length) break;
        const line = buffer.slice(start, i);
        if (c === "\r" && buffer[i + 1] === "\n") i++;
        start = i + 1;
        if (line.startsWith("event:")) name = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5) + "\n";
        else if (!line) {
          if (data) {
            const event: unknown = JSON.parse(data);
            if (!object(event) || typeof event.type !== "string" || (name && name !== event.type)) {
              throw new Error("Invalid response event");
            }
            yield event;
          }
          data = "";
          name = "";
        }
      }
      buffer = buffer.slice(start);
      scanned = buffer.length - (buffer.endsWith("\r") ? 1 : 0);
      if (buffer.length + data.length > 8 * 1024 * 1024) throw new Error("Oversized response event");
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Only response.completed can authorize a tool call or supply persisted
 * content. Never reconstruct either from deltas, summaries or partial JSON. */
export async function readXaiStream(body: ReadableStream<Uint8Array>, stream: XaiStream) {
  const items = new Map<string, { answer: boolean; phase: unknown }>();
  const searches = new Set<string>();
  let functionCall = false;
  let firstEvent = true;
  try {
    for await (const event of events(body)) {
      if (firstEvent) {
        firstEvent = false;
        stream.onFirstEvent?.();
      }
      const type = event.type;
      if (type === "response.completed") {
        if (!object(event.response)) throw new Error("Invalid completion");
        return event.response;
      }
      if (type === "error" || type === "response.failed" || type === "response.incomplete") {
        throw new Error("Incomplete response");
      }

      const item = object(event.item) ? event.item : undefined;
      const id = event.item_id ?? item?.id;
      const key = typeof id === "string" ? id : "#" + event.output_index;
      if (type === "response.output_item.added" || type === "response.output_item.done") {
        if (!item || typeof item.type !== "string") throw new Error("Invalid response item");
        const metadata = { answer: answerMessage(item), phase: item.phase };
        items.set(key, metadata);
        if (typeof event.output_index === "number") items.set("#" + event.output_index, metadata);
        if (item.type === "function_call") functionCall = true;
        if (item.type !== "web_search_call") continue;
      }
      if (type === "response.function_call_arguments.delta" || type === "response.function_call_arguments.done") {
        functionCall = true;
      }
      if (type === "response.web_search_call.in_progress" || type === "response.web_search_call.searching" ||
          (type === "response.output_item.added" && item?.status !== "completed" && item?.status !== "failed")) {
        if (!searches.size) stream.onSearch(true);
        searches.add(key);
      } else if (type === "response.web_search_call.completed" || type === "response.web_search_call.failed" ||
                 type === "response.output_item.done") {
        if (searches.delete(key) && !searches.size) stream.onSearch(false);
      } else if (type === "response.output_text.delta") {
        if (typeof event.delta !== "string") throw new Error("Invalid answer delta");
        const message = items.get(key) ?? items.get("#" + event.output_index);
        if (functionCall || searches.size || (message && !message.answer)) continue;
        if (event.role != null && event.role !== "assistant") continue;
        if (event.phase != null && event.phase !== "final_answer") continue;
        if (stream.requireFinalPhase && (event.phase ?? message?.phase) !== "final_answer") continue;
        // Serialize authorization checks before progressing to another
        // delta or reporting completion, even when both share one chunk.
        if (event.delta) await stream.onText(event.delta);
      }
    }
    throw new Error("Missing completion");
  } finally {
    if (searches.size) stream.onSearch(false);
  }
}
