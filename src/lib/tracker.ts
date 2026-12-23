import { createHash } from "node:crypto";
import type { ExpensePayload } from "./contract";

export const NOTES_URL = "https://muqmebuumdvbhxzdwxll.supabase.co/functions/v1/notes";

const MAX_ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRY_AFTER_MS = 60_000;

export class TrackerSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrackerSendError";
  }
}

export function notesEndpoint(): string {
  if (process.env.VITEST === "true") {
    const override = process.env.NOTES_URL?.trim() ?? "";
    if (override) return override;
  }
  return NOTES_URL;
}

function joinNames(names: string[]): string {
  if (names.length === 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function cleanWhat(text: string): string {
  return text
    .replace(/[¥$€£]\s*[\d,]+(?:\.\d+)?/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:JPY|USD|EUR|yen)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** One payment line the tracker can parse: date, what, full amount, currency, who paid. */
export function formatPaymentNote(payload: ExpensePayload): string {
  const date = payload.date.trim();
  const what = cleanWhat(payload.description || payload.merchant.name || "Expense") || "Expense";
  const amount = `${Math.trunc(payload.totalJpy)} JPY`;
  const others = payload.participants.map((name) => name.trim()).filter((name) => name && name !== payload.paidBy);
  const withPeople = others.length > 0 ? ` with ${joinNames(others)}` : "";
  const paidBy = payload.paidBy.trim();
  const paid = paidBy ? `, ${paidBy} paid` : "";
  return `${date} ${what}${withPeople} ${amount}${paid}`.replace(/\s+/g, " ").trim();
}

export function requestIdFor(expenseId: string, text: string): string {
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
  return `nhq-${expenseId}-${hash}`.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryAfterMs(header: string | null): number | null {
  if (!header) return 1000;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const when = Date.parse(header);
  if (!Number.isNaN(when)) return Math.max(0, when - Date.now());
  return 1000;
}

function errorCode(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== "object") return "";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : "";
}

async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function doneStatus(status: number, body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const value = (body as { status?: unknown }).status;
  if (status === 202 && value === "pending_review") return true;
  if (status === 200 && value === "already_received") return true;
  return false;
}

function failForStatus(status: number, code: string, retryAfterHeader: string | null): TrackerSendError {
  if (status === 400 || code === "invalid_json" || code === "invalid_text" || code === "invalid_request_id") {
    return new TrackerSendError("The payment tracker could not read this expense note");
  }
  if (status === 401 || code === "unauthorized") {
    return new TrackerSendError("The payment tracker token is wrong, expired, or revoked. Save a new token.");
  }
  if (status === 403 || code === "trip_locked") {
    return new TrackerSendError("The trip is closed to new payment drafts");
  }
  if (status === 405 || code === "method_not_allowed") {
    return new TrackerSendError("The payment tracker rejected the request method");
  }
  if (status === 409 && code === "inbox_full") {
    return new TrackerSendError("The payment tracker already has 100 drafts waiting. Review some, then retry.");
  }
  if (status === 409 && code === "request_id_reused") {
    return new TrackerSendError("This expense note was already sent with different text");
  }
  if (status === 413 || code === "too_large") {
    return new TrackerSendError("The payment note was too large to send");
  }
  if (status === 429 || code === "rate_limited") {
    const waitMs = retryAfterMs(retryAfterHeader) ?? 1000;
    const seconds = Math.max(1, Math.ceil(waitMs / 1000));
    return new TrackerSendError(`The payment tracker asked to wait ${seconds} seconds before sending again`);
  }
  if (status >= 300 && status < 400) {
    return new TrackerSendError("The payment tracker redirected; the draft was not confirmed as received");
  }
  return new TrackerSendError("The payment tracker could not take this draft");
}

export async function sendToTracker(
  payload: ExpensePayload,
  token: string,
  options: {
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<void> {
  const trimmed = token.trim();
  if (!trimmed) throw new TrackerSendError("Save your payment tracker token before confirming");
  if (Math.trunc(payload.totalJpy) <= 0) {
    throw new TrackerSendError("Set the full amount before confirming");
  }

  const text = formatPaymentNote(payload);
  if (text.length > 4000) throw new TrackerSendError("The payment note was too large to send");
  const requestId = requestIdFor(payload.id, text);
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const url = notesEndpoint();

  let lastError: TrackerSendError | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${trimmed}`,
        },
        body: JSON.stringify({ text, request_id: requestId }),
      });
      const body = await readJsonBody(response);
      if (doneStatus(response.status, body)) return;

      const code = errorCode(body);
      if (response.status === 429 || code === "rate_limited") {
        const waitMs = retryAfterMs(response.headers.get("retry-after"));
        if (waitMs === null || waitMs > MAX_RETRY_AFTER_MS || attempt === MAX_ATTEMPTS) {
          throw failForStatus(429, "rate_limited", response.headers.get("retry-after"));
        }
        lastError = failForStatus(429, "rate_limited", response.headers.get("retry-after"));
        await sleep(waitMs);
        continue;
      }

      const retryable = response.status >= 500 || response.status === 0;
      if (retryable && attempt < MAX_ATTEMPTS) {
        lastError = new TrackerSendError("The payment tracker did not accept this draft");
        await sleep(250 * 2 ** (attempt - 1));
        continue;
      }
      if (retryable) {
        throw new TrackerSendError("The payment tracker did not accept this draft. Try again.");
      }
      throw failForStatus(response.status, code, response.headers.get("retry-after"));
    } catch (err) {
      if (err instanceof TrackerSendError) throw err;
      const timedOut = err instanceof Error && err.name === "AbortError";
      lastError = timedOut
        ? new TrackerSendError("The payment tracker timed out and may have received this note. Retry to check.")
        : new TrackerSendError("The payment tracker did not accept this draft");
      if (attempt < MAX_ATTEMPTS) {
        await sleep(250 * 2 ** (attempt - 1));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new TrackerSendError("The payment tracker did not accept this draft. Try again.");
}
