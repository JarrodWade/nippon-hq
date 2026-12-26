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
    return err.status === 408 || err.status >= 500;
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
    setTimeout(resolve, ms);
  });
}

/** An uncertain POST may already have run tools. Only this request's stored
 * user message acknowledges it. After that, read failures never restore a draft. */
export async function sendChatTurn(
  form: FormData,
  requestId: string,
  onAccepted?: (messages: ChatMessage[]) => void,
): Promise<ChatApiResult> {
  form.set("requestId", requestId);
  const matching = (result: ChatApiResult) => {
    const messages = result.messages.filter((message) => message.requestId === requestId);
    return messages.some((message) => message.role === "user") ? { ...result, messages } : null;
  };
  let accepted: ChatApiResult | null = null;
  try {
    accepted = matching(await apiJson<ChatApiResult>("/api/messages", {
      method: "POST", body: form, signal: AbortSignal.timeout(30_000),
    }));
  } catch (err) {
    if (err instanceof ApiClientError && !isTransientChatFailure(err)) throw err;
  }

  const deadline = Date.now() + REPLY_WAIT_MS;
  const url = `/api/messages?requestId=${encodeURIComponent(requestId)}`;
  if (!accepted) {
    try {
      accepted = matching(await apiJson<ChatApiResult>(url, { signal: AbortSignal.timeout(10_000) }));
    } catch {
      // Preserve the draft and its ID for an idempotent retry.
    }
    if (!accepted) throw new Error("Delivery unconfirmed. Retry this message to check or send it.");
  }
  onAccepted?.(accepted.messages);
  while (accepted.pending && Date.now() < deadline) {
    await sleep(REPLY_POLL_MS);
    try {
      const result = await apiJson<ChatApiResult>(url, { signal: AbortSignal.timeout(10_000) });
      accepted = matching(result) ?? accepted;
    } catch {
      // Keep the acknowledgement across temporary polling failures.
    }
  }
  return accepted;
}

export async function readChatMessages(afterId: string | null): Promise<ChatApiResult> {
  const query = afterId ? `?after=${encodeURIComponent(afterId)}` : "";
  return apiJson<ChatApiResult>(`/api/messages${query}`);
}
