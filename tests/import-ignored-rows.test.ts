import { expect, it } from "vitest";
import { POST as save } from "../src/app/api/import/save/route";
import { sql } from "../src/lib/db";
import { readAiEvents } from "../src/lib/ai-health";
import { classification } from "../src/lib/document-audit";
import { blankImportItem } from "../src/lib/import-evidence";
import { getTrip, listCities, listIdeas } from "../src/lib/plan";
import { addTripEmail, claimDocumentForExtraction, getTripDocument, saveDocumentExtraction, updateTripDocument } from "../src/lib/trip-documents";
import { mutateHeaders, openTestSession } from "./helpers";

const post = (cookie: string, body: object) => save(new Request("http://local/api/import/save", {
  method: "POST", headers: mutateHeaders(cookie),
  body: JSON.stringify({ waiting: true, items: [], approved: [], ...body }),
}));

async function review(label: string, count: number, unfinished = false) {
  const { id } = await addTripEmail({ text: label });
  const rows = Array.from({ length: count }, (_, i) => blankImportItem({
    kind: "idea", category: "sites", sourceDocumentId: id, title: label + " " + i,
  }));
  const claimed = await claimDocumentForExtraction(id);
  const progress = { total: 3, pending: 1, failed: 1, completed: 1 };
  const doc = await saveDocumentExtraction(id, {
    attempt: claimed!.attempt, extractedItems: rows,
    extractionStatus: unfinished ? "needs_attention" : "ready",
    extractionMeta: unfinished ? { sectionProgress: progress, warnings: ["Check the remaining sections."] } : {},
  });
  const range = (...indexes: number[]) => ({ id, count, startedAt: doc!.extractionStartedAt, indexes });
  return { id, rows, range, progress };
}

it("ignores only the named rows, keeps other suggestions in order, and never publishes the email", async () => {
  const cookie = await openTestSession();
  const a = await review("Private original", 4);
  const b = await review("Skip all", 2);
  const c = await review("Untouched", 1);
  const before = [await getTrip(), await listCities(), await listIdeas(null)];
  const input = { documentIds: [a.id, b.id], ignoredRows: [a.range(3, 1), b.range(0, 1)] };
  const response = await post(cookie, input);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ changeId: null });
  expect((await post(cookie, input)).status).toBe(200);
  expect(await getTripDocument(a.id)).toMatchObject({
    body: "Private original", status: "waiting", extractionStatus: "needs_attention",
    attachedId: null, extractedItems: [a.rows[0], a.rows[2]],
  });
  expect(await getTripDocument(b.id)).toMatchObject({
    body: "Skip all", status: "kept", extractionStatus: "skipped", attachedId: null,
  });
  expect(await getTripDocument(c.id)).toMatchObject({ status: "waiting", extractionStatus: "ready" });
  expect([await getTrip(), await listCities(), await listIdeas(null)]).toEqual(before);
  expect((await post(cookie, { documentIds: [a.id], ignoredRows: [a.range(0)] })).status).toBe(409);
});

it("only observes a document as imported when one of its plans was selected", async () => {
  const cookie = await openTestSession();
  const pilot = { member: { id: "m-jarrod", name: "Pilot" }, tokenHash: "test" };
  const reviews = async () => (await readAiEvents(pilot)).filter(e => e.feature === "document" && e.evidence.reviewed);
  const a = await review("Ignored document", 2);
  const b = await review("Selected document", 1);
  for (const doc of [a, b]) await classification(doc.id, { source: "llm", items: doc.rows });
  const before = (await reviews()).length;
  expect((await post(cookie, { documentIds: [a.id], ignoredRows: [a.range(1)] })).status).toBe(200);
  expect(await reviews()).toHaveLength(before);
  expect((await post(cookie, {
    documentIds: [a.id, b.id], ignoredRows: [{ ...a.range(0), count: 1 }], items: [b.rows[0]],
  })).status).toBe(200);
  expect(await reviews()).toHaveLength(before + 1);
});

it("quick save keeps only held rows and manual save finishes the selected document", async () => {
  const cookie = await openTestSession();
  const a = await review("Quick", 3);
  const b = await review("Manual", 3);
  const c = await review("Other", 2);
  const before = await listIdeas(null);
  const response = await post(cookie, {
    documentIds: [a.id, b.id, c.id], items: [a.rows[0], b.rows[0]],
    ignoredRows: [a.range(1), b.range(1), c.range(0)], keepWaiting: [a.range(2)],
  });
  expect(response.status).toBe(200);
  expect(await getTripDocument(a.id)).toMatchObject({ status: "waiting", extractedItems: [a.rows[2]] });
  expect(await getTripDocument(b.id)).toMatchObject({ status: "kept", extractionStatus: "applied" });
  expect(await getTripDocument(c.id)).toMatchObject({ status: "waiting", extractedItems: [c.rows[1]], attachedId: null });
  const added = (await listIdeas(null)).filter(i => !before.some(row => row.id === i.id));
  expect(added.map(i => i.title).sort()).toEqual(["Manual 0", "Quick 0"]);
  const attached = await getTripDocument(a.id);
  const last = { ...a.range(0), count: 1 };
  expect((await post(cookie, { documentIds: [a.id], ignoredRows: [last] })).status).toBe(200);
  expect(await getTripDocument(a.id)).toMatchObject({ status: "kept", attachedId: attached!.attachedId, body: "Quick" });
});

it("retains incomplete sections, warnings and resume data even after resolving every visible row", async () => {
  const cookie = await openTestSession();
  const a = await review("Ignore unfinished", 1, true);
  const b = await review("Save unfinished", 2, true);
  const c = await review("Partial unfinished", 2, true);
  for (const { id } of [a, b, c]) {
    await sql(`update trip_documents set extraction_meta=extraction_meta || '{"resume":{"checkpoint":1}}'::jsonb where id=$1`, [id]);
  }
  const response = await post(cookie, {
    documentIds: [a.id, b.id, c.id], items: [b.rows[0]],
    ignoredRows: [a.range(0), b.range(1), c.range(1)],
  });
  expect(response.status).toBe(200);
  for (const { id, progress } of [a, b, c]) {
    expect(await getTripDocument(id)).toMatchObject({
      status: "waiting", extractionStatus: "needs_attention", sectionProgress: progress,
      extractionWarnings: ["Check the remaining sections."], extractedItems: id === c.id ? [c.rows[0]] : [],
    });
    expect(await sql("select extraction_meta->'resume' as resume from trip_documents where id=$1", [id]))
      .toEqual([{ resume: { checkpoint: 1 } }]);
  }
});

it("rejects stale versions, out-of-bounds or overlapping indexes, and conflicting actions atomically", async () => {
  const cookie = await openTestSession();
  const a = await review("Invalid batch", 3);
  const b = await review("Other proposal", 1);
  const before = await listIdeas(null);
  const base = { documentIds: [a.id, b.id], items: [a.rows[0]], ignoredRows: [a.range(1), b.range(0)] };
  for (const range of [a.range(1, 1), a.range(3), a.range(0, 1, 2),
    { ...a.range(1), startedAt: null }, { ...a.range(1), count: 2 }]) {
    expect((await post(cookie, { ...base, ignoredRows: [range, b.range(0)] })).status).toBe(409);
  }
  expect((await post(cookie, { ...base, keepWaiting: [a.range(1)] })).status).toBe(409);
  for (const changes of [
    { waiting: false }, { documentIds: [a.id] }, { leaveDocumentIds: [b.id] },
    { deferredDocuments: [{ id: a.id }] }, { ignoredRows: [a.range(1), b.range(0), b.range(0)] },
    { keepWaiting: [b.range(0)] }, { ignoredRows: [a.range(-1), b.range(0)] },
  ]) expect((await post(cookie, { ...base, ...changes })).status).toBe(400);
  expect(await getTripDocument(a.id)).toMatchObject({ status: "waiting", extractedItems: a.rows });
  expect(await getTripDocument(b.id)).toMatchObject({ status: "waiting", extractedItems: b.rows });
  expect(await listIdeas(null)).toEqual(before);
});

it("rejects another owner's document and stale rows after retry or removal from review", async () => {
  const cookie = await openTestSession();
  const other = await openTestSession("Joel");
  const doc = await review("Owner only", 1);
  const request = { documentIds: [doc.id], ignoredRows: [doc.range(0)] };
  expect((await post(other, request)).status).toBe(409);
  const retry = await claimDocumentForExtraction(doc.id, { force: true });
  expect((await post(cookie, request)).status).toBe(409);
  const newer = await saveDocumentExtraction(doc.id, {
    attempt: retry!.attempt, extractionStatus: "ready", extractedItems: doc.rows,
  });
  expect((await post(cookie, request)).status).toBe(409);
  await updateTripDocument(doc.id, { status: "kept" });
  expect((await post(cookie, { ...request, ignoredRows: [{ ...doc.range(0), startedAt: newer!.extractionStartedAt }] })).status)
    .toBe(409);
  expect(await getTripDocument(doc.id)).toMatchObject({ status: "kept", extractionStatus: "ready", body: "Owner only" });
});
