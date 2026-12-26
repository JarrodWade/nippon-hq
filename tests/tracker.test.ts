import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExpensePayload } from "../src/lib/contract";
import { formatPaymentNote, requestIdFor, sendToTracker } from "../src/lib/tracker";


const payload: ExpensePayload = {
  schema: "nippon-hq.expense.v1",
  id: "11111111-1111-4111-8111-111111111111",
  trip: "Nippon V3",
  description: "Dinner at Ramiro",
  merchant: { name: "Ramiro", originalName: "" },
  date: "2027-05-03",
  paidBy: "Ana",
  participants: ["Ana", "Joel"],
  splits: [
    { name: "Ana", jpy: 2275, usd: 22.75 },
    { name: "Joel", jpy: 2275, usd: 22.75 },
  ],
  lineItems: [],
  taxJpy: 0,
  totalJpy: 4550,
  totalUsd: 45.5,
  fx: { rate: 0.01, source: "test", asOf: "2026-12-22", isFallback: true },
  notes: "",
  submittedBy: "Ana",
  createdAt: "2026-12-22T00:00:00.000Z",
};

const token = "vpt_synthetic_example";
const text = formatPaymentNote(payload);
const ref = requestIdFor(payload.id, text);

function accepted(duplicate = false) {
  return Response.json({ id: "note-1", status: duplicate ? "already_received" : "pending_review", duplicate },
    { status: duplicate ? 200 : 202 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("payment note text", () => {
  it("keeps payer instructions out of the tracker title", () => {
    expect(formatPaymentNote(payload)).toBe("2027-05-03 Dinner at Ramiro with Joel 4550 JPY");
  });
});

describe("notes endpoint", () => {
  it("posts only text and a stable request_id and treats duplicates as accepted", async () => {
    const post = vi.fn().mockResolvedValueOnce(accepted()).mockResolvedValueOnce(accepted(true));
    vi.stubGlobal("fetch", post);
    await sendToTracker(token, text, ref);
    await sendToTracker(token, text, ref);
    expect(post).toHaveBeenCalledTimes(2);
    for (const [url, init] of post.mock.calls) {
      expect(url).toBe("https://muqmebuumdvbhxzdwxll.supabase.co/functions/v1/notes");
      expect(init).toMatchObject({
        method: "POST", redirect: "manual", cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      });
      expect(JSON.parse(init.body)).toEqual({ text, request_id: ref });
    }
  });

});
