import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as draftExpenseRoute } from "../src/app/api/expenses/draft/route";
import { POST as messagesRoute } from "../src/app/api/messages/route";
import type { Bootstrap, ChatMessage, Expense } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { openTestSession, TEST_PASSWORD, TEST_TRIP } from "./helpers";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

const sampleExpense: Expense = {
  id: "exp-legacy-ramen",
  status: "draft",
  error: null,
  trackerNote: "2027-02-14 ¥9,600 Ramen (Jarrod, Joel, Robby)",
  canSendToTracker: false,
  retryAt: null,
  payload: {
    schema: "nippon-hq.expense.v1",
    id: "exp-legacy-ramen",
    trip: "Japan February",
    description: "Ramen",
    merchant: { name: "Ichiran", originalName: "一蘭" },
    date: "2027-02-14",
    paidBy: "Jarrod",
    participants: ["Jarrod", "Joel", "Robby"],
    splits: [
      { name: "Jarrod", jpy: 3200, usd: 21.33 },
      { name: "Joel", jpy: 3200, usd: 21.33 },
      { name: "Robby", jpy: 3200, usd: 21.34 },
    ],
    lineItems: [],
    taxJpy: 873,
    totalJpy: 9600,
    totalUsd: 64,
    fx: { rate: 1 / 150, source: "test", asOf: "2027-02-14", isFallback: false },
    notes: "",
    submittedBy: "Jarrod",
    createdAt: "2027-02-14T12:00:00.000Z",
  },
};

const sampleBootstrap: Bootstrap = {
  trip: {
    name: "Japan February",
    month: 2,
    windowNote: "",
    startDate: "2027-02-11",
    endDate: "2027-02-23",
  },
  me: { id: "m-jarrod", name: "Jarrod", photoUrl: null },
  members: [
    { id: "m-jarrod", name: "Jarrod", photoUrl: null },
    { id: "m-joel", name: "Joel", photoUrl: null },
    { id: "m-robby", name: "Robby", photoUrl: null },
  ],
  cities: [],
  stays: [],
  flights: [],
  trains: [],
  ideas: [],
  documents: [],
  unmatchedMail: [],
  pendingMail: [],
  forwardingAddress: null,
  memberEmail: null,
  memberEmailVerified: false,
  status: { tracker: "live", llm: "demo", google: "off", legacyTrackerToken: false },
};

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: "trip-japan-feb" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/trips/trip-japan-feb/chat",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: sampleBootstrap,
    expenses: [sampleExpense],
    loading: false,
    error: null,
    expensesError: null,
    refresh: vi.fn(),
    refreshExpenses: vi.fn(),
    requireMember: () => true,
    upsertExpenseLocal: vi.fn(),
    showToast: vi.fn(),
    undoChange: vi.fn(),
  }),
}));

import { ChatComposer } from "../src/components/ChatComposer";
import { ChatView, LegacyExpenseChip } from "../src/components/ChatView";
import { submitExpenseDraft } from "../src/components/expense-draft";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.XAI_API_KEY;
  delete process.env.XAI_BASE_URL;
});

describe("Option B: dedicated POST /api/expenses/draft", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("runs a single-shot structured JSON call, inserts into expenses only, never writes chat_messages, and deduplicates requestId", async () => {
    const stub = await listen((_req, res) => {
      json(
        res,
        200,
        completed([
          messageOutput(
            JSON.stringify({
              ok: true,
              error: null,
              description: "Ichiran Ramen",
              totalJpy: 4800,
              paidBy: "Jarrod",
              participants: ["Jarrod", "Joel"],
              merchantName: "Ichiran",
              merchantOriginal: "一蘭",
              date: "2027-02-14",
              taxJpy: 436,
              notes: "",
              lineItems: [
                { original: "天然とんこつラーメン", translated: "Tonkotsu Ramen", quantity: 2, amountJpy: 4800 },
              ],
            }),
          ),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;

    const cookie = await openTestSession("Jarrod");
    const [chatBefore] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    const [expBefore] = await sql<{ n: string }>("select count(*)::text as n from expenses");

    const makeReq = (reqId: string) => {
      const form = new FormData();
      form.set("text", "Split with Joel");
      form.set("image", new File([PNG], "receipt.png", { type: "image/png" }));
      form.set("timeZone", "Asia/Tokyo");
      form.set("requestId", reqId);
      return draftExpenseRoute(
        new Request("http://local/api/expenses/draft", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
          body: form,
        }),
      );
    };

    const first = await makeReq("draft-idem-1");
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.isDemo).toBe(false);
    expect(firstBody.expense.status).toBe("draft");
    expect(firstBody.expense.payload.description).toBe("Ichiran Ramen");
    expect(firstBody.expense.payload.totalJpy).toBe(4800);
    expect(firstBody.expense.payload.participants).toEqual(["Jarrod", "Joel"]);
    expect(firstBody.expense.payload.date).toBe("2027-02-14");

    // Verify focused single-shot structured JSON request (no tools, strict json_schema, input_image)
    expect(stub.requests).toHaveLength(1);
    const sent = JSON.parse(stub.requests[0]!.body) as {
      store: boolean;
      tools: unknown[];
      text?: { format?: { type?: string; name?: string; strict?: boolean } };
      input: { role?: string; content?: unknown }[];
    };
    expect(sent.store).toBe(false);
    expect(sent.tools).toEqual([]);
    expect(sent.text?.format?.type).toBe("json_schema");
    expect(sent.text?.format?.name).toBe("expense_draft");
    expect(sent.text?.format?.strict).toBe(true);
    expect(sent.input).toHaveLength(2);
    const userParts = sent.input[1]?.content as { type: string; image_url?: string }[];
    expect(userParts.some((p) => p.type === "input_image" && p.image_url?.startsWith("data:image/png"))).toBe(true);

    // Retry with identical requestId returns the same expense without another LLM call or duplicate DB row
    const second = await makeReq("draft-idem-1");
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.expense.id).toBe(firstBody.expense.id);
    expect(stub.requests).toHaveLength(1);

    const [chatAfter] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    const [expAfter] = await sql<{ n: string }>("select count(*)::text as n from expenses");
    expect(Number(chatAfter?.n)).toBe(Number(chatBefore?.n));
    expect(Number(expAfter?.n)).toBe(Number(expBefore?.n) + 1);

    await closeServer(stub.server);
  });

  it("returns a clear 422 inline error without writing expenses or chat_messages when amount is unreadable", async () => {
    const stub = await listen((_req, res) => {
      json(
        res,
        200,
        completed([
          messageOutput(
            JSON.stringify({
              ok: false,
              error: "Could not read a yen total from that photo. Add a note with the amount.",
              description: "",
              totalJpy: null,
              paidBy: null,
              participants: [],
              merchantName: "",
              merchantOriginal: "",
              date: "",
              taxJpy: 0,
              notes: "",
              lineItems: [],
            }),
          ),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;

    const cookie = await openTestSession("Jarrod");
    const [chatBefore] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    const [expBefore] = await sql<{ n: string }>("select count(*)::text as n from expenses");

    const form = new FormData();
    form.set("image", new File([PNG], "blurry.png", { type: "image/png" }));
    form.set("requestId", "draft-unreadable-1");
    const res = await draftExpenseRoute(
      new Request("http://local/api/expenses/draft", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
        body: form,
      }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("yen total");

    const [chatAfter] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    const [expAfter] = await sql<{ n: string }>("select count(*)::text as n from expenses");
    expect(Number(chatAfter?.n)).toBe(Number(chatBefore?.n));
    expect(Number(expAfter?.n)).toBe(Number(expBefore?.n));

    await closeServer(stub.server);
  });

  it("rejects tracker tokens and empty submissions and returns clear demo error when note has no amount", async () => {
    const cookie = await openTestSession("Jarrod");

    const tokenForm = new FormData();
    tokenForm.set("text", "vpt_secret_token_123456");
    const tokenRes = await draftExpenseRoute(
      new Request("http://local/api/expenses/draft", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
        body: tokenForm,
      }),
    );
    expect(tokenRes.status).toBe(400);

    const emptyRes = await draftExpenseRoute(
      new Request("http://local/api/expenses/draft", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
        body: new FormData(),
      }),
    );
    expect(emptyRes.status).toBe(400);

    const noAmountForm = new FormData();
    noAmountForm.set("text", "ramen tonight");
    const noAmountRes = await draftExpenseRoute(
      new Request("http://local/api/expenses/draft", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
        body: noAmountForm,
      }),
    );
    expect(noAmountRes.status).toBe(422);
    expect((await noAmountRes.json()).error).toContain("yen amount");
  });
});

describe("Option B: Expenses client never posts to /api/messages", () => {
  it("submitExpenseDraft posts FormData with requestId to /api/expenses/draft only", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ expense: sampleExpense, isDemo: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.set("text", "¥9,600 for ramen");
    form.set("timeZone", "Asia/Tokyo");
    const result = await submitExpenseDraft(form, "req-client-1");
    expect(result.expense.id).toBe(sampleExpense.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe("/api/expenses/draft");
    expect(calledInit?.method).toBe("POST");
    expect((calledInit?.body as FormData).get("requestId")).toBe("req-client-1");
  });

  it("ExpensesView no longer imports sendChatTurn or posts to /api/messages", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/components/ExpensesView.tsx"), "utf8");
    expect(source).toContain("submitExpenseDraft");
    expect(source).not.toContain("sendChatTurn");
    expect(source).not.toContain("/api/messages");
    expect(source).not.toContain("Note sent to chat");
  });
});

describe("Option B: Chat stays conversational and renders legacy expenseId rows as compact link chips", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("redirects expense requests in Chat to Expenses without creating an expense row", async () => {
    const cookie = await openTestSession("Jarrod");
    const [before] = await sql<{ n: string }>("select count(*)::text as n from expenses");

    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    const res = await messagesRoute(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP },
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const reply = body.messages[1];
    expect(reply.expenseId).toBeNull();
    expect(reply.text).toContain("Expenses tab");

    const [after] = await sql<{ n: string }>("select count(*)::text as n from expenses");
    expect(Number(after?.n)).toBe(Number(before?.n));
  });

  it("renders legacy expenseId chat rows as a compact 1-line link chip to Expenses, not an ExpenseCard", () => {
    const legacyMessage: ChatMessage = {
      id: "msg-legacy-1",
      author: null,
      role: "assistant",
      text: "Draft for Ramen: ¥9,600 paid by Jarrod.",
      imageUrl: null,
      expenseId: sampleExpense.id,
      actions: [],
      isDemo: false,
      createdAt: "2027-02-14T12:00:00.000Z",
    };

    const html = renderToStaticMarkup(React.createElement(ChatView, { initialMessages: [legacyMessage] }));

    // Renders compact 1-line station-styled link chip to Expenses
    expect(html).toContain('href="/trips/trip-japan-feb/expenses#expense-exp-legacy-ramen"');
    expect(html).toContain(">EX<");
    expect(html).toContain("Expense draft · ¥9,600 Ramen");
    expect(html).toContain("Expenses →");

    // Does NOT render full ExpenseCard controls inline in Chat
    expect(html).not.toContain("Log &amp; send draft");
    expect(html).not.toContain("Log here");
    expect(html).not.toContain("Tracker note");
    expect(html).not.toContain("Split equally");

    // Fallback when linked expense is not in local list
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(LegacyExpenseChip, { expenseId: "exp-unknown", tripId: "trip-japan-feb" }),
    );
    expect(fallbackHtml).toContain('href="/trips/trip-japan-feb/expenses#expense-exp-unknown"');
    expect(fallbackHtml).toContain("Expense · View in Expenses");
    expect(fallbackHtml).toContain("Expenses →");
  });

  it("updates Chat copy so it no longer invites sending a receipt or logging expenses", () => {
    const emptyChatHtml = renderToStaticMarkup(React.createElement(ChatView, { initialMessages: [] }));
    expect(emptyChatHtml).toContain("Private chat");
    expect(emptyChatHtml).toContain("Ask about a booking or translate a menu. Trip edits are shared with your group.");
    expect(emptyChatHtml).toContain('placeholder="Ask about this trip"');
    expect(emptyChatHtml).not.toContain("drop a receipt");
    expect(emptyChatHtml).not.toContain("draft an expense");

    const composerHtml = renderToStaticMarkup(React.createElement(ChatComposer));
    expect(composerHtml).toContain('placeholder="Ask or update the trip"');
    expect(composerHtml).toContain('aria-label="Attach a photo or trip document"');
    expect(composerHtml).not.toContain("log an expense");
    expect(composerHtml).not.toContain("or receipt");
  });
});
