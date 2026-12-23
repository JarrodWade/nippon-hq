import type { ChatMessage } from "@/lib/contract";
import { ApiClientError, apiJson } from "./api";

export type TripMemoryFact = {
  id: string;
  fact: string;
  saidBy: string;
  createdAt: string;
};

export type ChatApiResult = {
  messages: ChatMessage[];
  pending?: boolean;
  memory?: TripMemoryFact[];
  hasArchive?: boolean;
  archive?: boolean;
};

const REPLY_WAIT_MS = 180_000;
const REPLY_POLL_MS = 1000;

export function isTransientChatFailure(err: unknown): boolean {
  if (err instanceof ApiClientError) {
    return err.status === 408 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes("timed out") ||
    message.includes("timeout") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network request failed") ||
    message.includes("load failed")
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** Poll until the assistant reply is stored, even if the original POST dropped. */
export async function waitForChatReply(afterId: string | null): Promise<ChatApiResult> {
  const deadline = Date.now() + REPLY_WAIT_MS;
  let last: ChatApiResult = { messages: [], pending: true };
  while (Date.now() < deadline) {
    const query = afterId ? `?after=${encodeURIComponent(afterId)}` : "";
    last = await apiJson<ChatApiResult>(`/api/messages${query}`);
    if (!last.pending) return last;
    await sleep(REPLY_POLL_MS);
  }
  return last;
}

export async function readChatMessages(afterId: string | null): Promise<ChatApiResult> {
  const query = afterId ? `?after=${encodeURIComponent(afterId)}` : "";
  return apiJson<ChatApiResult>(`/api/messages${query}`);
}
