import type { ExpensePayload } from "./contract";

export function trackerLive(): boolean {
  return (process.env.TRACKER_URL ?? "").trim() !== "";
}

export function mapTrackerPayload(payload: ExpensePayload): unknown {
  return payload;
}

export async function sendToTracker(payload: ExpensePayload, fetchImpl: typeof fetch = fetch): Promise<void> {
  const url = process.env.TRACKER_URL?.trim() ?? "";
  if (!url) return;
  const key = process.env.TRACKER_API_KEY?.trim() ?? "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: key ? `Bearer ${key}` : "",
        "idempotency-key": payload.id,
      },
      body: JSON.stringify(mapTrackerPayload(payload)),
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error("Tracker redirected; the expense was not confirmed as sent");
    }
    if (!response.ok) {
      throw new Error(`Tracker returned ${response.status}`);
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("The tracker timed out and may have received this expense");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
