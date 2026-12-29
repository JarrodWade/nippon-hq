import { openChatStream, type Delivery } from "./chat-stream-reader";
import type { ChatMessage } from "@/lib/contract";
import { ApiClientError, apiJson, apiResponse, tripIdFromPath } from "./api";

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
const FALLBACK_DELAYS = [250, 650, 1000];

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

// iOS can suspend both timers and connections. Pause hidden reads and check
// immediately on resume, including when the completion signal was missed.
function waitForCheck(delay: number, deadline: number, wake?: AbortSignal, stop?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const page = typeof document === "undefined" ? undefined : document;
    const hidden = () => page?.visibilityState === "hidden";
    const remaining = Math.max(0, deadline - Date.now());
    const timer = setTimeout(finish, hidden() ? remaining : Math.min(delay, remaining));
    function finish() {
      clearTimeout(timer);
      page?.removeEventListener("visibilitychange", resume);
      wake?.removeEventListener("abort", resume);
      stop?.removeEventListener("abort", finish);
      resolve();
    }
    function resume() {
      if (!hidden()) finish();
    }
    page?.addEventListener("visibilitychange", resume);
    wake?.addEventListener("abort", resume);
    stop?.addEventListener("abort", finish);
    if (stop?.aborted) finish();
    else if (wake?.aborted) resume();
  });
}

// A progress GET may still be hanging when EOF arrives. Give a healthy
// response time to finish, then cancel only that read. The next iteration
// consumes the wake signal and fetches the saved reply with fresh permission.
async function readProgress(url: string, headers: HeadersInit | undefined, wake?: AbortSignal, stop?: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  stop?.addEventListener("abort", cancel);
  const timeout = setTimeout(cancel, 10_000);
  let grace: ReturnType<typeof setTimeout> | undefined;
  const onClose = () => { grace = setTimeout(() => controller.abort(), 300); };
  wake?.addEventListener("abort", onClose, { once: true });
  try {
    return await apiJson<ChatApiResult>(url, { headers, signal: controller.signal });
  } finally {
    wake?.removeEventListener("abort", onClose);
    stop?.removeEventListener("abort", cancel);
    clearTimeout(grace);
    clearTimeout(timeout);
  }
}

/** An uncertain POST may already have run tools. Only this request's stored
 * user message acknowledges it. After that, read failures never restore a draft. */
export async function sendChatTurn(
  form: FormData,
  requestId: string,
  onAccepted?: (messages: ChatMessage[]) => void,
  onProgress?: (progress: ChatProgress | null, startedAt?: number) => void,
  tripId = tripIdFromPath(),
  delivery?: Delivery,
): Promise<ChatApiResult> {
  const post = new AbortController();
  const cancel = () => post.abort();
  delivery?.signal.throwIfAborted();
  delivery?.signal.addEventListener("abort", cancel);
  try {
    return await deliver(form, requestId, tripId, post, onAccepted, onProgress, delivery);
  } finally {
    delivery?.signal.removeEventListener("abort", cancel);
    cancel();
  }
}

async function deliver(
  form: FormData, requestId: string, tripId: string | null, post: AbortController,
  onAccepted?: (messages: ChatMessage[]) => void,
  onProgress?: (progress: ChatProgress | null, startedAt?: number) => void,
  delivery?: Delivery,
) {
  const headers = tripId ? { "x-nippon-trip": tripId } : undefined;
  form.set("requestId", requestId);
  const matching = (result: ChatApiResult) => {
    const messages = result.messages.filter((message) => message.requestId === requestId);
    return messages.some((message) => message.role === "user") ? { ...result, messages } : null;
  };
  let accepted: ChatApiResult | null = null;
  const started = performance.now();
  const wake = new AbortController();
  let stream: Awaited<ReturnType<typeof openChatStream>> | undefined;
  let firstTextMs: number | undefined;
  let measure = false;
  const ackTimeout = setTimeout(() => post.abort(), 30_000);
  let acceptedStartedAt = Date.now();
  try {
    const response = await apiResponse("/api/messages", {
      method: "POST", headers: { ...headers, accept: "application/x-ndjson", ...(delivery && { "x-chat-stream": "1" }) },
      body: form, signal: post.signal,
    });
    if (response.body && response.headers.get("content-type")?.startsWith("application/x-ndjson")) {
      stream = await openChatStream(response);
      accepted = matching(stream.ack);
      measure = !!accepted && response.headers.get("x-chat-measure") === "1";
      if (!accepted) {
        stream.cancel();
        stream = undefined;
      }
    } else accepted = matching(await response.json());
  } catch (err) {
    stream?.cancel();
    stream = undefined;
    if (err instanceof ApiClientError && !isTransientChatFailure(err)) throw err;
  } finally {
    clearTimeout(ackTimeout);
  }
  delivery?.signal.throwIfAborted();

  const deadline = Date.now() + REPLY_WAIT_MS;
  const url = `/api/messages?requestId=${encodeURIComponent(requestId)}`;
  const recovering = () => {
    if (delivery && !delivery.signal.aborted) delivery.preview({ text: "", label: "Checking for a reply" });
  };
  if (!accepted) {
    recovering();
    acceptedStartedAt = Date.now();
    try {
      accepted = matching(await apiJson<ChatApiResult>(url, { headers, signal: AbortSignal.timeout(10_000) }));
    } catch {
      // Preserve the draft and its ID for an idempotent retry.
    }
    if (!accepted) throw new Error("Delivery unconfirmed. Retry this message to check or send it.");
  }
  delivery?.signal.throwIfAborted();
  const acknowledged = performance.now();
  if (measure) delivery?.measure?.();
  onAccepted?.(accepted.messages);
  if (accepted.progress !== undefined || !accepted.pending) {
    onProgress?.(accepted.pending ? normalizeChatProgress(accepted.progress) : null, acceptedStartedAt);
  }
  let streamed = !!stream;
  if (stream) {
    post.signal.addEventListener("abort", stream.cancel, { once: true });
    const preview: Delivery["preview"] = frame => {
      if (!delivery || post.signal.aborted || delivery.signal.aborted) return;
      if (measure && frame?.text.trim()) firstTextMs ??= Math.round(performance.now() - started);
      delivery.preview(frame);
    };
    void stream.consume(requestId, preview).catch(() => {
      // Discard any partial preview. Only the permission-checked poll can
      // confirm the reply after a broken stream.
      preview({ text: "", label: "Checking for a reply" });
    }).finally(() => wake.abort());
  }
  let polls = 0;
  while (accepted.pending && Date.now() < deadline) {
    const delay = streamed ? (polls === 0 ? 1000 : 2000) : FALLBACK_DELAYS[polls] ?? 1500;
    await waitForCheck(delay, deadline, streamed ? wake.signal : undefined, delivery?.signal);
    delivery?.signal.throwIfAborted();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") continue;
    if (wake.signal.aborted) streamed = false;
    polls++;
    const pollStartedAt = Date.now();
    try {
      const result = await readProgress(url, headers, streamed ? wake.signal : undefined, delivery?.signal);
      // A different tab may have cleared this private turn after acceptance.
      if (!result.pending && result.messages.length === 0) return result;
      const matched = matching(result);
      if (matched) {
        accepted = matched;
        if (accepted.progress !== undefined || !accepted.pending) {
          onProgress?.(accepted.pending ? normalizeChatProgress(accepted.progress) : null, pollStartedAt);
        }
      }
    } catch (error) {
      // Keep the acknowledgement across temporary polling failures. A revoked
      // session or membership must stop reads without restoring a sent draft.
      if (error instanceof ApiClientError && [401, 403, 404].includes(error.status)) break;
    }
  }
  if (measure && process.env.NEXT_PUBLIC_CHAT_TIMINGS === "1") {
    console.info("chat.delivery", {
      ...(firstTextMs !== undefined && { firstTextMs }), ackMs: Math.round(acknowledged - started), totalMs: Math.round(performance.now() - started), polls,
    });
  }
  return accepted;
}
