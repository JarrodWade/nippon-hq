import type { ChatMessage } from "@/lib/contract";
import { ApiClientError, apiJson, tripIdFromPath } from "./api";

export type TripMemoryFact = {
  id: string;
  fact: string;
  saidBy: string;
  canRemove: boolean;
  createdAt: string;
};

export const CHAT_PROGRESS_LABELS = ["Checking weather", "Trip updated"] as const;
export type ChatProgressLabel = (typeof CHAT_PROGRESS_LABELS)[number];

export type ChatProgress = {
  requestId: string;
  label: ChatProgressLabel;
};

export type ChatApiResult = {
  messages: ChatMessage[];
  pending?: boolean;
  reset?: boolean;
  progress?: ChatProgress | null;
  memory?: TripMemoryFact[];
  hasArchive?: boolean;
  archive?: boolean;
};

export function normalizeChatProgress(value: unknown): ChatProgress | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { requestId?: unknown; label?: unknown };
  if (typeof record.requestId !== "string" || !record.requestId.trim()) return null;
  if (typeof record.label !== "string") return null;
  if (!(CHAT_PROGRESS_LABELS as readonly string[]).includes(record.label)) return null;
  return {
    requestId: record.requestId,
    label: record.label as ChatProgressLabel,
  };
}

export function pendingStatusCopy(progress: ChatProgress | null): {
  label: string;
  sublabel: string;
} {
  if (progress?.label === "Checking weather") {
    return { label: "Checking weather", sublabel: "天気を確認中…" };
  }
  if (progress?.label === "Trip updated") {
    return { label: "Trip updated", sublabel: "予定を更新しました" };
  }
  return { label: "Thinking…", sublabel: "考え中…" };
}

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
  onProgress?: (progress: ChatProgress | null, startedAt?: number) => void,
  tripId = tripIdFromPath(),
): Promise<ChatApiResult> {
  const headers = tripId ? { "x-nippon-trip": tripId } : undefined;
  form.set("requestId", requestId);
  const matching = (result: ChatApiResult) => {
    const messages = result.messages.filter((message) => message.requestId === requestId);
    return messages.some((message) => message.role === "user") ? { ...result, messages } : null;
  };
  let accepted: ChatApiResult | null = null;
  let acceptedStartedAt = Date.now();
  try {
    accepted = matching(await apiJson<ChatApiResult>("/api/messages", {
      method: "POST", headers, body: form, signal: AbortSignal.timeout(30_000),
    }));
  } catch (err) {
    if (err instanceof ApiClientError && !isTransientChatFailure(err)) throw err;
  }

  const deadline = Date.now() + REPLY_WAIT_MS;
  const url = `/api/messages?requestId=${encodeURIComponent(requestId)}`;
  if (!accepted) {
    acceptedStartedAt = Date.now();
    try {
      accepted = matching(await apiJson<ChatApiResult>(url, { headers, signal: AbortSignal.timeout(10_000) }));
    } catch {
      // Preserve the draft and its ID for an idempotent retry.
    }
    if (!accepted) throw new Error("Delivery unconfirmed. Retry this message to check or send it.");
  }
  onAccepted?.(accepted.messages);
  if (accepted.progress !== undefined || !accepted.pending) {
    onProgress?.(accepted.pending ? normalizeChatProgress(accepted.progress) : null, acceptedStartedAt);
  }
  while (accepted.pending && Date.now() < deadline) {
    await sleep(REPLY_POLL_MS);
    const pollStartedAt = Date.now();
    try {
      const result = await apiJson<ChatApiResult>(url, { headers, signal: AbortSignal.timeout(10_000) });
      // A different tab may have cleared this private turn after acceptance.
      if (!result.pending && result.messages.length === 0) return result;
      const matched = matching(result);
      if (matched) {
        accepted = matched;
        if (accepted.progress !== undefined || !accepted.pending) {
          onProgress?.(accepted.pending ? normalizeChatProgress(accepted.progress) : null, pollStartedAt);
        }
      }
    } catch {
      // Keep the acknowledgement across temporary polling failures.
    }
  }
  return accepted;
}
