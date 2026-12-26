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

describe("payment note text", () => {
  it("keeps payer instructions out of the tracker title", () => {
    expect(formatPaymentNote(payload)).toBe("2027-05-03 Dinner at Ramiro with Joel 4550 JPY");
  });

  it("includes a different payer when they share the bill with the sender", () => {
    expect(formatPaymentNote(payload, "Joel")).toBe("2027-05-03 Dinner at Ramiro with Ana 4550 JPY");
  });

  it("keeps the same request_id for the same expense text", () => {
    const text = formatPaymentNote(payload);
    expect(requestIdFor(payload.id, text)).toBe(requestIdFor(payload.id, text));
    expect(requestIdFor(payload.id, text)).toMatch(/^[A-Za-z0-9._:-]{1,100}$/);
    expect(requestIdFor(payload.id, `${text} extra`)).not.toBe(requestIdFor(payload.id, text));
  });

  it("keeps a single line and omits private details and non-bill amounts", () => {
    const text = formatPaymentNote({
      ...payload,
      description: "Dinner\n¥4,550",
      participants: ["Ana", "Joel", "Joel", "member@example.test"],
      notes: "not for export",
      lineItems: [{ original: "secret", translated: "private", quantity: 1, amountJpy: 100 }],
    });
    expect(text).toBe("2027-05-03 Dinner with Joel 4550 JPY");
  });

  it.each(["4111 1111 1111 1111", "password: secret", "vpt_example_value", "https://example.test", "０９０-１２３４-５６７８"])(
    "drops potentially private fields containing %s", description => {
      expect(formatPaymentNote({ ...payload, description, paidBy: description, participants: [description] }))
        .toBe("2027-05-03 Ramiro 4550 JPY");
    },
  );

  it("does not invent a bill amount", () => {
    expect(formatPaymentNote({ ...payload, totalJpy: 0 })).toBe("");
    expect(formatPaymentNote({ ...payload, totalJpy: 10.1 })).toBe("");
  });
});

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

  it.each([
    [400, "invalid_json"], [400, "invalid_text"], [400, "invalid_request_id"],
    [401, "unauthorized"], [403, "trip_locked"], [405, "method_not_allowed"],
    [409, "request_id_reused"], [409, "inbox_full"], [413, "too_large"], [429, "rate_limited"],
    [200, "unexpected_response"], [302, "unexpected_response"],
  ] as const)("stops after %i %s with a safe message", async (status, code) => {
    const post = vi.fn().mockResolvedValue(Response.json({ error: { code, message: token } },
      { status, headers: { "Retry-After": "47" } }));
    vi.stubGlobal("fetch", post);
    await expect(sendToTracker(token, text, ref)).rejects.toMatchObject({
      code, retryAfterSeconds: status === 429 ? 47 : null, message: expect.not.stringContaining(token),
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("backs off, preserves the request body and handles an earlier delivery", async () => {
    vi.useFakeTimers();
    const post = vi.fn().mockRejectedValueOnce(new Error(token)).mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(accepted(true));
    vi.stubGlobal("fetch", post);
    const result = sendToTracker(token, text, ref);
    await vi.advanceTimersByTimeAsync(499);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(post).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(post).toHaveBeenCalledTimes(3);
    expect(new Set(post.mock.calls.map(([, init]) => init.body)).size).toBe(1);
  });

  it("stops after four attempts without exposing a network error", async () => {
    vi.useFakeTimers();
    const post = vi.fn().mockRejectedValue(new Error(token));
    vi.stubGlobal("fetch", post);
    const result = expect(sendToTracker(token, text, ref)).rejects.toMatchObject({
      code: "server_error", message: expect.not.stringContaining(token),
    });
    await vi.advanceTimersByTimeAsync(3500);
    await result;
    expect(post).toHaveBeenCalledTimes(4);
  });

  it("checks length and line limits and request ID locally", async () => {
    const post = vi.fn();
    vi.stubGlobal("fetch", post);
    for (const note of ["  ", token, "x".repeat(4001), Array(51).fill(text).join("\n")]) {
      await expect(sendToTracker(token, note, ref)).rejects.toMatchObject({ code: "invalid_text" });
    }
    await expect(sendToTracker(token, text, "invalid id")).rejects.toMatchObject({ code: "invalid_request_id" });
    await expect(sendToTracker(token, text, token)).rejects.toMatchObject({ code: "invalid_request_id" });
    expect(post).not.toHaveBeenCalled();
  });
});
