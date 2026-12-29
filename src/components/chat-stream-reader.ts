import { isChatStage, type ChatStage } from "@/lib/chat-stages";
import type { ChatApiResult } from "./chat-wait";

export type Preview = { text: string; label: ChatStage | "Checking for a reply" | null };
export type Delivery = {
  signal: AbortSignal;
  preview: (preview: Preview | null) => void;
  measure?: () => void;
};

// One persistent decoder handles split Unicode and multiple lines per packet.
// A malformed frame invalidates only the preview, never an acknowledged send.
export async function openChatStream(response: Response) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  async function line() {
    while (!buffer.includes("\n")) {
      const part = await reader.read();
      if (part.done) {
        if (buffer || decoder.decode()) throw new Error("Incomplete chat stream");
        return null;
      }
      buffer += decoder.decode(part.value, { stream: true });
      if (buffer.length > 512_000) throw new Error("Oversized chat stream");
    }
    const end = buffer.indexOf("\n");
    const value = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    return value;
  }

  const cancel = () => { void reader.cancel().catch(() => {}); };
  const ack: ChatApiResult = await line().catch(error => {
    cancel();
    throw error;
  });
  async function consume(requestId: string, receive: Delivery["preview"]) {
    let text = "";
    let showingText = false;
    for (;;) {
      const event = await line();
      if (event === null) return;
      if (event.requestId !== requestId) continue;
      if (event.type === "reset") {
        text = "";
        showingText = false;
        receive(null);
      } else if (event.type === "schedule" && typeof event.text === "string" && event.text.length <= 160) {
        // Keep the verified Journey fact through stage changes until real
        // answer text (or an explicit safety reset) replaces it.
        if (!showingText && event.text.trim()) {
          showingText = true;
          receive({ text: event.text, label: null });
        }
      } else if (event.type === "delta" && typeof event.text === "string") {
        text += event.text;
        if (text.length > 100_000) throw new Error("Preview too large");
        if (text.trim()) {
          showingText = true;
          receive({ text, label: null });
        }
      } else if (!showingText && event.type === "status" && (event.label === null || isChatStage(event.label))) {
        receive({ text: "", label: event.label });
      }
    }
  }
  return { ack, consume, cancel };
}
