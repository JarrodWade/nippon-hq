import { createHash } from "node:crypto";
export { formatPaymentNote } from "./payment-note";

const NOTES_URL = "https://muqmebuumdvbhxzdwxll.supabase.co/functions/v1/notes";
const MAX_ATTEMPTS = 4;

export class TrackerSendError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "TrackerSendError";
  }
}

export function requestIdFor(expenseId: string, text: string): string {
  return "nhq-" + createHash("sha256").update(JSON.stringify([expenseId, text])).digest("hex");
}

function retryDelay(header: string | null): number {
  if (!header) return 3600;
  const seconds = /^\d+$/.test(header) ? Number(header) : Math.ceil((Date.parse(header) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : 3600;
}

// Only display our own messages. Remote errors or fetch exceptions could
// include private request data.
function rejected(response: Response, code: unknown): TrackerSendError {
  switch (response.status) {
    case 400:
      return new TrackerSendError("The tracker could not read this note. Review it manually.",
        code === "invalid_json" || code === "invalid_request_id" ? code : "invalid_text");
    case 401:
      return new TrackerSendError("Reconnect the tracker with a new token for this trip.", "unauthorized");
    case 403:
      return new TrackerSendError("The trip is locked. Contact the tracker admin.", "trip_locked");
    case 405:
      return new TrackerSendError("The tracker cannot accept notes at this endpoint.", "method_not_allowed");
    case 409:
      return code === "inbox_full"
        ? new TrackerSendError("Review some drafts in the tracker to free up space, then retry.", "inbox_full")
        : new TrackerSendError("A different draft already uses this reference. Check the tracker before continuing.", "request_id_reused");
    case 413:
      return new TrackerSendError("The note is too long. Shorten it and paste it into the tracker.", "too_large");
    case 429:
      return new TrackerSendError("The tracker is temporarily rate limited. Wait before retrying.", "rate_limited",
        retryDelay(response.headers.get("retry-after")));
    default:
      return new TrackerSendError("Could not verify delivery. Check the tracker before retrying.", "unexpected_response");
  }
}

export async function sendToTracker(token: string, text: string, requestId: string): Promise<void> {
  if (!text.trim() || /vpt_/i.test(text) || text.length > 4000 || text.split(/\r\n?|\n/).length > 50) {
    throw new TrackerSendError("Check the amount, date and length of the note.", "invalid_text");
  }
  if (/vpt_/i.test(requestId) || !/^[A-Za-z0-9._:-]{1,100}$/.test(requestId)) {
    throw new TrackerSendError("The draft reference is invalid.", "invalid_request_id");
  }
  if (!/^vpt_[^\s\p{Cc}]+$/u.test(token)) {
    throw new TrackerSendError("Reconnect the tracker with a new token for this trip.", "unauthorized");
  }
  const body = JSON.stringify({ text, request_id: requestId });
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 500 * 2 ** (attempt - 1)));
    try {
      const response = await fetch(NOTES_URL, {
        method: "POST",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body,
      });
      if (response.status >= 500) {
        await response.body?.cancel();
        continue;
      }
      const data = await response.json().catch((error: unknown) => {
        // A broken connection while reading a success body counts as no answer.
        // A definite rejection must not be retried, even when its body is empty.
        if (response.ok && !(error instanceof SyntaxError)) throw error;
        return null;
      });
      if (typeof data?.id === "string" && data.id.trim() && (
        (response.status === 202 && data.status === "pending_review" && data.duplicate === false) ||
        (response.status === 200 && data.status === "already_received" && data.duplicate === true)
      )) return;
      throw rejected(response, data?.error?.code);
    } catch (error) {
      if (error instanceof TrackerSendError) throw error;
      // A timeout may happen after acceptance. Always retry the identical body.
    }
  }
  throw new TrackerSendError("Could not verify delivery after four attempts. Retry later with this same expense.", "server_error");
}
