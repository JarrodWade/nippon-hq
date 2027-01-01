import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/messages/route";
import type { AiEvidence, AiFeature } from "../src/lib/ai-health-types";
import { flushAiEvents, readAiEvents, withAiPilot } from "../src/lib/ai-health";
import { assess } from "../src/lib/ai-review";
import { expenseChanges, expenseChecks } from "../src/lib/ai-review-checks";
import { chatGuidance, reviewChange, writeIntents } from "../src/lib/chat-intent";
import { readRecommendation } from "../src/lib/chat-recommendations";
import { answerText, invalidRecommendation } from "../src/lib/chat-stream";
import { ChatTiming } from "../src/lib/chat-timing";
import type { ExpensePayload } from "../src/lib/contract";
import { buildPayload, confirmExpense, createDraft } from "../src/lib/expenses";
import * as fx from "../src/lib/fx";
import { blankImportItem, resolveImportEvidence } from "../src/lib/import-evidence";
import { applyStayYears, parseHotelSheet } from "../src/lib/import-hotels";
import { suggestedCheckouts } from "../src/lib/import-review";
import * as notes from "../src/lib/notes-tokens";
import { listIdeas } from "../src/lib/plan";
import { regressionCases, type RegressionId } from "../src/lib/quality-regressions";
import * as tracker from "../src/lib/tracker";
import { currentUser } from "../src/lib/trip-context";
import { openTestSession, readHeaders } from "./helpers";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected network request")));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const ids = (signals: string[]) => regressionCases(signals).map(c => c.id);
const outcomes = (feature: AiFeature, evidence: AiEvidence) => ids(assess({
  feature, evidence, kind: "outcome", status: "ok", at: "2031-01-01T00:00:00Z", traceId: "fixture",
}));

async function chatOutcome(record: () => void) {
  const session = { member: currentUser(), tokenHash: "fixture" };
  await withAiPilot(session, async () => {
    record();
    await flushAiEvents();
  });
  return (await readAiEvents(session))[0];
}

it("selects only fixed examples, ignores unknown input and ranks by signal count", () => {
  const unknown = ["__proto__", "constructor", "verbose\nPrivate text", "https://example.test/private", "save-receipt"];
  expect(regressionCases(unknown)).toEqual([]);
  const result = regressionCases(["verbose", "chat-timeout", ...unknown, "chat-fallback", "chat-timeout"]);
  expect(result).toEqual(regressionCases(["chat-fallback", "chat-timeout", "chat-timeout", "verbose"]));
  expect(result.map(({ id, count }) => [id, count])).toEqual([["chat-timeout", 3], ["chat-length", 1]]);
  expect(Object.keys(result[0]).sort()).toEqual(["count", "expected", "id", "scenario", "title"]);
});

it("maps all five semantic findings to deterministic checks", () => {
  expect(["intent_mismatch", "unsupported_claim", "incorrect_action", "unclear", "verbose"].flatMap(s => ids([s])))
    .toEqual(["chat-intent", "chat-claim", "chat-action", "chat-clarity", "chat-length"]);
});

it("covers the weekly report's feature flags", () => {
  expect(["chat-timeout", "chat-fallback", "tool-error", "import-issue", "document-issue", "selection-issue", "expense-issue"]
    .flatMap(s => ids([s]))).toEqual(["chat-timeout", "chat-timeout", "chat-markup", "hotel-rollover",
      "event-ticket", "selection-receipt", "expense-total"]);
});

// A new catalog entry must have a runnable test, selectable by its dashboard ID.
const replay: Record<RegressionId, () => void | Promise<void>> = {
  "selection-receipt"() {
    const receipt = { saveIntent: true, requested: 4, saved: 1, existing: 0, hasReceipt: true };
    expect(outcomes("selection", receipt)).toEqual(["selection-receipt"]);
    expect(outcomes("selection", { ...receipt, saved: 4, hasReceipt: false })).toEqual(["selection-receipt"]);
    expect(outcomes("selection", { ...receipt, saved: 3, existing: 1 })).toEqual([]);
    expect(outcomes("selection", { ...receipt, clarification: true })).toEqual([]);
  },

  async "chat-timeout"() {
    vi.stubEnv("XAI_API_KEY", "synthetic");
    const cookie = await openTestSession();
    const before = await listIdeas(null);
    for (const status of [504, 503]) {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status }));
      const body = new FormData();
      body.set("text", "How do I say good morning?");
      body.set("requestId", "synthetic-chat-" + status);
      const res = await POST(new Request("http://local/api/messages", { method: "POST", body,
        headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" } }));
      expect(res.status).toBe(200);
      expect((await res.json()).messages.at(-1)).toMatchObject({ actions: [], text: expect.stringMatching(/try again/i) });
      const events = await readAiEvents({ member: currentUser(), tokenHash: "fixture" });
      expect(events[0]).toMatchObject({ kind: "outcome", status: "fallback", evidence: { hasReceipt: false } });
      expect(events[1]).toMatchObject({ kind: "call", status: status === 504 ? "timeout" : "failed" });
      expect(ids(assess(events[1]))).toEqual(["chat-timeout"]);
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await listIdeas(null)).toEqual(before);
  },

  "chat-markup"() {
    const place = { title: "Birch Cafe", area: "East", category: "coffee", reason: "Quiet tables.", url: "https://example.test" };
    const reply = readRecommendation(`<grok type="recommend_places" places="${JSON.stringify([place])}" />`);
    expect(reply.offer).toMatchObject({ kind: "places", items: [{ title: place.title }] });
    expect(reply.text).not.toMatch(/<grok|example.test/);
    expect(readRecommendation('<grok type="recommend_places" places="[" />')).toEqual({ text: invalidRecommendation });
  },

  async "chat-delivery"() {
    const event = await chatOutcome(() => {
      const timing = new ChatTiming(performance.now() - 4000);
      timing.published({ type: "delta", text: "A preview" });
      timing.report(false, "fixture");
    });
    expect(event.evidence).toMatchObject({ streamed: true, committed: false });
    const flags = assess(event);
    expect(flags).toEqual(expect.arrayContaining(["slow-preview", "message-not-committed"]));
    expect(ids(flags)).toEqual(["chat-delivery"]);
  },

  "hotel-rollover"() {
    const sheet = "Sheet: Lodging\nDates | Hotel\n12/30-1/2 | Birch Lodge\n1/2-1/4 | Oak Lodge";
    const pending = parseHotelSheet(sheet, {})!.items;
    expect(pending[0]).toMatchObject({ yearRequired: true, checkIn: null, checkOut: null });
    const [first, next] = applyStayYears(pending, 2031);
    expect(first).toMatchObject({ checkIn: "2031-12-30", checkOut: "2032-01-02" });
    const incomplete = { ...first, checkOut: null };
    const rows = [next, incomplete].map(item => ({ item, key: item.title, docId: "sheet" }));
    const suggestions = suggestedCheckouts({ cities: [], stays: [], flights: [], trains: [], ideas: [] }, rows);
    expect(suggestions.get(first.title)).toMatchObject({ date: "2032-01-02", hotel: next.title });
    expect(incomplete.checkOut).toBeNull();
  },

  "event-ticket"() {
    const source = "ローソンチケット\nPickup: 2031-01-07\n公演名: Blue Concert\n公演日: 2031年1月10日 開場 17:00 開演 18:30\n座席 8A";
    const train = blankImportItem({ kind: "train", title: "Rail ticket", seat: "8A", checkIn: "2031-01-07" });
    expect(resolveImportEvidence(train, source, {})).toMatchObject({
      kind: "idea", category: "events", title: "Blue Concert", checkIn: "2031-01-10", startTime: "18:30", notes: "", seat: null,
    });
  },

  "expense-total"() {
    const receipt: ExpensePayload = {
      schema: "nippon-hq.expense.v2", currency: "USD", id: "fixture", trip: "Winter", date: "2031-01-01",
      description: "Tea", merchant: { name: "Birch", originalName: "" }, notes: "", createdAt: "2031-01-01T00:00:00Z",
      participants: ["A", "B"], paidBy: "A", submittedBy: "A", totalCents: 550, taxCents: 50,
      lineItems: [{ original: "Tea", translated: "", quantity: 2, amountCents: 500 }],
      splits: [{ name: "A", cents: 275 }, { name: "B", cents: 275 }],
    };
    const edited = { ...receipt, totalCents: 551 };
    const split = { ...edited, splits: [{ name: "A", cents: 276 }, receipt.splits[1]] };
    expect(outcomes("expense", expenseChanges(receipt, edited))).toEqual(["expense-total"]);
    expect(outcomes("expense", expenseChecks(edited))).toEqual(["expense-total"]);
    expect(expenseChecks(split).balanced).toBe(false);
    expect(expenseChecks({ ...split, taxCents: 51 }).balanced).toBe(true);
    expect(expenseChecks({ ...edited, taxCents: 51 }).balanced).toBe(false);
  },

  async "expense-delivery"() {
    vi.spyOn(fx, "getFxQuote").mockResolvedValue({ rate: 0.007, source: "test", asOf: "2031-01-01", isFallback: false });
    vi.spyOn(notes, "getNotesConnection").mockResolvedValue({ id: "fixture", token: "fixture", retryAt: null });
    const send = vi.spyOn(tracker, "sendToTracker").mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue(undefined);
    const draft = await createDraft(await buildPayload({ totalJpy: 700, paidBy: "A", submittedBy: "A",
      date: "2031-01-01", description: "Tea", participants: ["A"] }));
    const options = { send: true, expectedNote: draft.trackerNote!, expectedRevision: draft.revision };
    expect((await confirmExpense(draft.id, options))?.status).toBe("failed");
    expect((await confirmExpense(draft.id, { send: true, expectedNote: options.expectedNote, retry: true }))?.status).toBe("sent");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  },

  "chat-intent"() {
    const question = "Can you add places to my backlog?";
    expect(writeIntents(question)).toEqual([]);
    expect(chatGuidance(question)).toMatch(/backlog/i);
  },

  "chat-claim"() {
    const result = { text: "I saved Birch Cafe.", output: [], toolCalls: [], citations: [], searched: false };
    expect(answerText(result, [], false, "Where is Birch Cafe?")).toMatch(/no trip change/i);
  },

  async "chat-action"() {
    const before = await listIdeas(null);
    const [intent] = writeIntents("Add Birch Cafe to my backlog");
    const place = { title: "Birch Cafe", category: "coffee" };
    const proposal = await reviewChange("add_idea", { ...place, scheduledDate: "2031-01-01", startTime: "10:30" }, intent);
    expect(proposal.kind).toEqual("confirm-change");
    expect(proposal.proposal.fields).toEqual(place);
    expect(await listIdeas(null)).toEqual(before);
  },

  "chat-clarity"() {
    expect(chatGuidance("Add that")).toMatch(/please name/i);
    expect(writeIntents("Add that")).toEqual([]);
  },

  async "chat-length"() {
    for (const words of [150, 151]) {
      const event = await chatOutcome(() => new ChatTiming().report(true, "fixture", {
        text: "Example.  \n".repeat(words), isDemo: false, actions: [],
      }));
      expect(event.evidence.words).toBe(words);
      expect(ids(assess(event))).toEqual(words === 150 ? [] : ["chat-length"]);
    }
  },
};
for (const [id, run] of Object.entries(replay)) it(id, run);
