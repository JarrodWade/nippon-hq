import { afterEach, expect, it, vi } from "vitest";
import { POST as preview } from "../src/app/api/import/route";
import { POST as save } from "../src/app/api/import/save/route";
import { flushAiEvents, readAiEvents, withAiPilot } from "../src/lib/ai-health";
import { expenseChecks, reviewChanges } from "../src/lib/ai-review-checks";
import { blankImportItem, extractDocumentUnit } from "../src/lib/document-extract";
import { addTripEmail } from "../src/lib/trip-documents";
import { saveImport } from "../src/lib/import-save";
import { draftExpense } from "../src/lib/expense-draft";
import { buildPayload, confirmExpense, createDraft, patchExpense } from "../src/lib/expenses";
import * as fx from "../src/lib/fx";
import * as notes from "../src/lib/notes-tokens";
import * as tracker from "../src/lib/tracker";
import * as plan from "../src/lib/plan";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

const pilot = { member: { id: "m-jarrod", name: "Pilot" }, tokenHash: "synthetic" };
const food = blankImportItem({ kind: "idea", title: "PrivateCafe", category: "food", notes: "SecretNote" });
const model = (response: unknown) => {
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(async () => Response.json({
    status: "completed", usage: { input_tokens: 321, output_tokens: 32 },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(response) }] }],
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const events = async () => {
  await flushAiEvents();
  const all = await readAiEvents(pilot);
  expect(JSON.stringify(all)).not.toMatch(/PrivateCafe|SecretNote|HiddenCode|m-joel|m-jarrod|SyntheticPerson|PrivateReceipt|SyntheticFailure|:98371\b/);
  return all;
};
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("correlates one private direct preview with approved creations, reuse, failure and replay", async () => {
  const cookie = await openTestSession();
  model({ items: [food, food, food] });
  const form = new FormData();
  form.set("text", "PrivateCafe SecretNote");
  const res = await preview(new Request("http://local/api/import", { method: "POST",
    headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body: form }));
  expect(res.status).toBe(200);
  const { items, documents } = await res.json();
  const input = { items: items.slice(0, 2), documentIds: [documents[0].id], waiting: false, approved: [] };
  const submit = (payload: unknown) => save(new Request("http://local/api/import/save", {
    method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify(payload),
  }));
  expect((await submit({ ...input, items: [{ ...items[0], targetId: "wrong" }] })).status).toBe(400);
  expect((await submit(input)).status).toBe(200);
  expect((await submit(input)).status).toBe(200);
  const all = (await events()).filter(e => e.feature === "import");
  expect(all.find(e => e.kind === "call")).toMatchObject({ inputTokens: 321, status: "ok" });
  const offer = all.find(e => e.evidence.proposal)!;
  expect(offer.operationId).toBeTruthy();
  expect(JSON.stringify(all)).not.toContain(documents[0].id.split(":")[1]);
  const reviews = all.filter(e => e.operationId === offer.operationId && e.evidence.reviewed);
  expect(reviews).toHaveLength(3);
  expect(reviews.find(e => e.evidence.committed)?.evidence).toMatchObject({ selected: 2, created: 1, saved: 2, reused: 1, skipped: 1 });
  expect(reviews.some(e => e.status === "invalid")).toBe(true);
  expect(reviews.some(e => e.status === "skipped" && e.evidence.duplicate)).toBe(true);
});

it("keeps verification retry failures and folder corrections free of source details", () => withAiPilot(pilot, async () => {
  const primary = await addTripEmail({ name: "PrivateCafe", text: "Hotel reservation HiddenCode, check-in 2031-02-23, check-out 2031-02-25" });
  const fetch = model({ items: [food] });
  fetch.mockResolvedValueOnce(Response.json({ status: "completed", output: [
    { type: "message", content: [{ type: "output_text", text: JSON.stringify({ items: [food] }) }] },
  ] })).mockRejectedValueOnce(new Error("SyntheticFailure"));
  const doc = await extractDocumentUnit({ primary, siblings: [] }, { sessionHash: "test", userId: pilot.member.id });
  expect(doc?.extractedItems).toHaveLength(1);
  await saveImport({ waiting: true, approved: [], documentIds: [primary.id],
    items: [{ ...doc!.extractedItems![0]!, title: "Edited" }] });
  const all = (await events()).filter(e => e.feature === "document");
  expect(all.filter(e => e.kind === "call")).toHaveLength(2);
  expect(all.find(e => e.evidence.proposal)?.evidence).toMatchObject({ verified: false, retried: true, failed: true });
  expect(all.find(e => e.evidence.reviewed)?.evidence).toMatchObject({ edited: 1, selected: 1, created: 1 });
  expect(JSON.stringify(all)).not.toContain(primary.id);
  const other = { ...food, title: "Other" };
  expect(reviewChanges([other, food], [food])).toMatchObject({ edited: 0, skipped: 1 });
}));

const input = { requestId: "draft-test", text: "I paid ¥98371 for PrivateReceipt", me: "Pilot", userId: pilot.member.id,
  members: ["Pilot"], sessionHash: "synthetic", timeZone: "UTC", imageBytes: null, imageMime: null };
const receipt = { ok: true, error: null, description: "PrivateReceipt", paidBy: "Pilot", participants: ["Pilot"],
  merchantName: "PrivateCafe", merchantOriginal: "", notes: "SecretNote", date: "2031-01-01", taxJpy: 371, totalJpy: 98371,
  lineItems: [{ original: "PrivateCafe", translated: "", quantity: 2, amountJpy: 98000 }] };

it("checks whole yen, edits, failed delivery and successful retry without observing another creator", () => withAiPilot(pilot, async () => {
  vi.spyOn(fx, "getFxQuote").mockResolvedValue({ rate: 0.007, source: "test", asOf: "2031-01-01", isFallback: false });
  vi.spyOn(notes, "getNotesConnection").mockResolvedValue({ id: "mock", token: "mock", retryAt: null });
  vi.spyOn(tracker, "sendToTracker").mockRejectedValueOnce(new Error("SyntheticFailure")).mockResolvedValue(undefined);
  model(receipt);
  const { expense } = await draftExpense(input);
  const edited = await patchExpense(expense.id, { totalJpy: 99000 });
  const send = { send: true, expectedNote: edited!.trackerNote!, expectedRevision: edited!.revision };
  expect((await confirmExpense(expense.id, send))?.status).toBe("failed");
  expect((await confirmExpense(expense.id, { send: true, retry: true, expectedNote: send.expectedNote }))?.status).toBe("sent");
  const all = (await events()).filter(e => e.feature === "expense");
  expect(all.find(e => e.evidence.proposal)?.evidence).toMatchObject({ balanced: true, lineItems: 1 });
  expect(all.find(e => e.evidence.edited)?.evidence).toMatchObject({ balanced: false, amountChanged: true });
  expect(all.find(e => e.evidence.confirmed)?.evidence).toMatchObject({ posted: false, failed: true });
  expect(all.find(e => e.evidence.retried)?.evidence).toMatchObject({ posted: true, failed: false });
  expect(new Set(all.filter(e => e.kind === "outcome").map(e => e.operationId)).size).toBe(1);
  const other = await createDraft(await buildPayload({ ...receipt, submittedBy: "SyntheticPerson" }), "app",
    { requestId: "other", createdBy: "m-joel" });
  await patchExpense(other.id, { totalJpy: 99999 });
  expect((await events()).filter(e => e.feature === "expense")).toHaveLength(all.length);
}));

it("uses cents, checks tax-inclusive lines, mismatched splits and rejected USD notes", () => withAiPilot(pilot, async () => {
  await plan.patchTrip({ currency: "USD" }, { name: "Pilot", via: "app" });
  const usd = { ...receipt, totalCents: 98371, taxCents: 371,
    lineItems: [{ original: "PrivateCafe", translated: "", quantity: 2, amountCents: 98371 }] };
  model(usd);
  const { expense } = await draftExpense({ ...input, requestId: "usd", text: "paid $983.71" });
  const p = expense.payload;
  if (p.currency !== "USD") throw new Error("Expected USD");
  expect(expenseChecks(p).balanced).toBe(true);
  expect(expenseChecks({ ...p, splits: [{ name: "Pilot", cents: 10 }] }).balanced).toBe(false);
  await expect(draftExpense({ ...input, requestId: "wrong", text: "paid $12.00" })).rejects.toThrow(/match/);
  expect((await events()).some(e => e.feature === "expense" && e.status === "invalid" && e.evidence.matched === false)).toBe(true);
}));

it("keeps malformed model data out of events and ignores nonpilot previews", async () => {
  const bad = { items: [{ title: "SecretNote", notes: "SyntheticFailure" }] };
  model(bad);
  async function run(name: string) {
    const cookie = await openTestSession(name);
    const form = new FormData();
    form.set("text", "PrivateCafe");
    return preview(new Request("http://local/api/import", { method: "POST",
      headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body: form }));
  }
  const before = (await events()).length;
  expect((await run("Joel")).status).toBe(502);
  expect((await events()).length).toBe(before);
  expect((await run("Jarrod")).status).toBe(502);
  const all = await events();
  expect(all[0]).toMatchObject({ feature: "import", kind: "outcome", status: "invalid" });
});

it("never puts JSON parser excerpts into a document error", () => withAiPilot(pilot, async () => {
  const primary = await addTripEmail({ name: "Example", text: "PrivateCafe SecretNote" });
  model({}).mockResolvedValueOnce(Response.json({ status: "completed", output: [
    { type: "message", content: [{ type: "output_text", text: "SecretNote is not JSON" }] },
  ] }));
  const result = await extractDocumentUnit({ primary, siblings: [] }, { sessionHash: "test", userId: pilot.member.id });
  expect(result?.extractionError).toBe("Could not read that document");
  expect((await events()).some(e => e.feature === "document" && e.status === "invalid")).toBe(true);
}));
