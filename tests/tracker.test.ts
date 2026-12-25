import { describe, expect, it } from "vitest";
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

describe("payment note text", () => {
  it("writes date, what, full amount, currency, and who paid", () => {
    expect(formatPaymentNote(payload)).toBe("2027-05-03 Dinner at Ramiro with Joel 4550 JPY, Ana paid");
  });

  it("keeps the same request_id for the same expense text", () => {
    const text = formatPaymentNote(payload);
    expect(requestIdFor(payload.id, text)).toBe(requestIdFor(payload.id, text));
    expect(requestIdFor(payload.id, text)).toMatch(/^[A-Za-z0-9._:-]{1,100}$/);
    expect(requestIdFor(payload.id, `${text} extra`)).not.toBe(requestIdFor(payload.id, text));
  });

  it("does not send expense text off the app", async () => {
    await expect(sendToTracker()).rejects.toThrow(/disabled/);
  });
});
