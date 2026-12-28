import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as draft } from "../src/app/api/expenses/draft/route";
import { GET, PATCH } from "../src/app/api/expenses/[id]/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { POST as retry } from "../src/app/api/expenses/[id]/tracker/route";
import { GET as summary } from "../src/app/api/expenses/summary/route";
import { ExpenseCard } from "../src/components/ExpenseCard";
import { ExpensesView } from "../src/components/ExpensesView";
import { sql } from "../src/lib/db";
import { draftExpense } from "../src/lib/expense-draft";
import { expenseCurrency, parseMinor } from "../src/lib/money";
import { parseExpenseNote } from "../src/lib/note";
import { createTrip } from "../src/lib/trips";
import * as plan from "../src/lib/plan";
import * as fx from "../src/lib/fx";
import * as tracker from "../src/lib/tracker";
import * as store from "../src/lib/store";
import * as xai from "../src/lib/xai";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ tripId: "road-trip" }) }));
vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: { trip: { name: "Road trip", currency: "USD" }, status: { tracker: "live" }, members: [] },
    expenses: [], loading: false,
  }),
}));

let cookie: string;
beforeEach(async () => {
  cookie = await openTestSession();
  vi.spyOn(store, "llmConfigured").mockReturnValue(false);
});
afterEach(() => vi.restoreAllMocks());

async function setCurrency(currency: "USD" | "JPY" | null) {
  await plan.patchTrip({ currency }, { name: "Owner", via: "app" });
}

function create(text: string, currency?: string) {
  const form = new FormData();
  form.set("text", text);
  if (currency) form.set("currency", currency);
  return draft(new Request("http://local/api/expenses/draft", {
    method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body: form,
  }));
}

it("logs paid $123.45 for gas, keeps exact shares, and blocks tracker delivery even on retry", async () => {
  await setCurrency("USD");
  const quote = vi.spyOn(fx, "getFxQuote").mockRejectedValue(new Error("unexpected FX"));
  const send = vi.spyOn(tracker, "sendToTracker").mockRejectedValue(new Error("unexpected send"));
  const { expense } = await (await create("paid $123.45 for gas", "USD")).json();
  expect(expense.payload).toMatchObject({ currency: "USD", totalCents: 12345, description: "Gas" });
  expect(expense.payload).not.toHaveProperty("totalJpy");
  expect(expense.payload).not.toHaveProperty("fx");
  expect(tracker.formatPaymentNote(expense.payload)).toBe("");
  const html = renderToStaticMarkup(<ExpenseCard expense={expense} />);
  expect(html).toContain("$123.45");
  expect(html).toContain("Log here");
  expect(html).not.toMatch(/¥|Tracker note|Log &amp; send|Est\. FX/);
  const ctx = { params: Promise.resolve({ id: expense.id }) };
  const request = (body: unknown, method = "POST") => new Request("http://local/api/expenses/x", {
    method, headers: mutateHeaders(cookie), body: JSON.stringify(body),
  });
  const other = await createTrip({ id: "m-jarrod", name: "Jarrod" }, { name: "Other" });
  expect((await GET(new Request("http://local/api/expenses/x", { headers: readHeaders(cookie, other.id) }), ctx)).status).toBe(404);
  const patch = (payload: unknown, expectedRevision = expense.revision) =>
    PATCH(request({ payload, expectedRevision }, "PATCH"), ctx);
  for (const invalid of [{ totalJpy: 12345 }, { totalCents: 123.45 }, { currency: "JPY" }, { splits: [{ name: "Jarrod", jpy: 12345 }] }]) {
    expect((await patch(invalid)).status).toBe(400);
  }
  const { expense: edited } = await (await patch({ participants: ["Jarrod", "Sean"] })).json();
  expect(edited.payload.splits).toEqual([{ name: "Jarrod", cents: 6173 }, { name: "Sean", cents: 6172 }]);
  const splits = [{ name: "Jarrod", cents: 10000 }, { name: "Sean", cents: 2345 }];
  const { expense: custom } = await (await patch({ splits }, edited.revision)).json();
  const reviewed = { expectedRevision: custom.revision };
  expect((await confirm(request({ ...reviewed, sendToTracker: true }), ctx)).status).toBe(409);
  const { expense: logged } = await (await confirm(request(reviewed), ctx)).json();
  expect(logged).toMatchObject({ status: "logged", canSendToTracker: false, trackerNote: "", payload: { splits } });
  await setCurrency("JPY");
  expect((await retry(request({ expectedNote: "12345 JPY" }), ctx)).status).toBe(409);
  const result = await summary(new Request("http://local/api/expenses/summary", { headers: readHeaders(cookie) }));
  expect((await result.json()).summary).toMatchObject({ loggedTotalJpy: 0, loggedTotalUsd: 123.45, nativeUsdCents: 12345 });
  expect(quote).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("uses the trip setting for unmarked amounts and rejects unsupported, stale and conflicting currency", async () => {
  expect(expenseCurrency({ name: "Legacy" })).toBe("JPY");
  await setCurrency(null);
  expect((await create("¥1000")).status).toBe(409);
  await setCurrency("JPY");
  expect((await create("paid $123.45 for gas")).status).toBe(422);
  expect((await create("paid 123", "USD")).status).toBe(409);
  await setCurrency("USD");
  expect((await create("¥900 ramen")).status).toBe(422);
  expect((await create("NT$100 for lunch")).status).toBe(422);
  expect(parseExpenseNote("paid 12.30 for gas", "Me", [], "USD")).toMatchObject({ totalCents: 1230 });
  expect(parseExpenseNote("paid $1,234.56", "Me", [], "USD")).toMatchObject({ totalCents: 123456 });
  expect(parseExpenseNote("paid $123.456", "Me", [], "USD")).toBeNull();
  expect(parseMinor("0.29", "USD")).toBe(29);
  expect(parseMinor("123,45", "USD")).toBe(12345);
  expect(parseMinor("0.001", "USD")).toBeNaN();
  expect(parseMinor("123.45", "JPY")).toBeNaN();
  const html = renderToStaticMarkup(<ExpensesView summaryOverride={{
    loggedCount: 1, loggedTotalJpy: 0, loggedTotalUsd: 123.45, nativeUsdCents: 12345, draftCount: 0, failedCount: 0,
  }} />);
  expect(html).toContain("$123.45 for gas");
  expect(html).toContain("Everyone on this trip can see drafts and receipt photos.");
  expect(html).not.toMatch(/¥|tracker token/i);
});

it("requests and saves receipt totals, tax and items in cents", async () => {
  await setCurrency("USD");
  vi.mocked(store.llmConfigured).mockReturnValue(true);
  const mock = vi.spyOn(xai, "xaiRespond").mockResolvedValue({
    text: JSON.stringify({
      ok: true, error: null, description: "Fuel", totalCents: 12345, taxCents: 345, merchantName: "",
      merchantOriginal: "", date: "", paidBy: null, participants: [], notes: "",
      lineItems: [{ original: "Gas", translated: "Gas", quantity: 1, amountCents: 12000 }],
    }),
    toolCalls: [], output: [], citations: [], searched: false,
  });
  const { expense } = await draftExpense({
    requestId: "usd-photo", text: "", me: "Jarrod", userId: "m-jarrod", members: ["Jarrod"],
    sessionHash: "test", imageBytes: Buffer.from("mock"), imageMime: "image/png", timeZone: "America/Phoenix",
  });
  const request = JSON.stringify(mock.mock.calls[0][0]);
  expect(request).toContain("12345 cents");
  expect(request).not.toMatch(/Jpy|yen/);
  expect(expense.payload).toMatchObject({ totalCents: 12345, taxCents: 345, lineItems: [{ amountCents: 12000 }] });
});

it("preserves untagged JPY and its historical FX alongside native cents on a USD trip", async () => {
  await setCurrency("USD");
  const legacy = {
    schema: "nippon-hq.expense.v1", id: "legacy-yen", trip: "Taipei and Kyoto", description: "Tea",
    date: "2026-12-28", merchant: { name: "", originalName: "" }, participants: ["Jarrod"],
    paidBy: "Jarrod", submittedBy: "Jarrod", notes: "", createdAt: new Date().toISOString(),
    splits: [{ name: "Jarrod", jpy: 900, usd: 6 }], totalJpy: 900, taxJpy: 0, totalUsd: 6,
    lineItems: [], fx: { rate: 1 / 150, source: "test", asOf: "2026-12-28", isFallback: false },
  };
  await sql("insert into expenses (id, trip_id, status, payload) values ($1,$2,'logged',$3::jsonb)",
    [legacy.id, TEST_TRIP, JSON.stringify(legacy)]);
  const read = new Request("http://local/api/expenses/summary", { headers: readHeaders(cookie) });
  const { expense } = await (await GET(read, { params: Promise.resolve({ id: legacy.id }) })).json();
  expect(expense.payload).toEqual(legacy);
  const html = renderToStaticMarkup(<ExpenseCard expense={expense} />);
  expect(html).toContain("¥900");
  expect(html).toContain("$6.00");
  expect(html).not.toContain("Send tracker draft");
  const data = (await (await summary(read)).json()).summary;
  expect(data.loggedTotalJpy).toBe(900);
  expect(data.loggedTotalUsd).toBe(6 + (data.nativeUsdCents ?? 0) / 100);
});
