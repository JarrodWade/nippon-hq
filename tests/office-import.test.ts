import { afterEach, expect, it, vi } from "vitest";
import { POST as preview } from "../src/app/api/import/route";
import { EXCEL, WORD } from "../src/lib/office";
import { extractOfficeText } from "../src/lib/office-text";
import { readImportFile } from "../src/lib/import-file";
import { blankImportItem, extractDocumentUnit } from "../src/lib/document-extract";
import type { ImportItem, TripFolderDocument } from "../src/lib/contract";
import { saveImport } from "../src/lib/import-save";
import { reviewWarnings } from "../src/lib/import-review";
import { listIdeas } from "../src/lib/plan";
import { addTripEmail, addTripFile, listTripDocuments } from "../src/lib/trip-documents";
import { openTestSession, TEST_TRIP } from "./helpers";
import { excel, packageXml, word, wordParts } from "./office-fixtures";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("reads Word headings and tables, rich strings, styled dates and separate visible sheets in workbook order", async () => {
  expect(await extractOfficeText(word, WORD)).toMatch(/^# Day 1 — 2027-01-07\nDrive with Sean\s+\| Phoenix → Montgomery/);
  const text = await extractOfficeText(excel, EXCEL);
  expect(text).toMatch(/Sheet: Meals\nA: 2027-01-07 \| B: 12:00 \| C: Lunch at Soup & Co. \|[\s\S]*Sheet: Ideas\nMaybe 京都庭園/);
  expect(text).not.toMatch(/unsafe|Secret/);
});

it("rejects archive and XML abuse, wrong packages, legacy and invalid Office files without fetching resources", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const bytes of [
    excel, word.subarray(0, 80), Buffer.from("fake"),
    packageXml({ ...wordParts, "../escape": "unsafe" }),
    packageXml({ ...wordParts, "word/vbaProject.bin": "unsafe" }),
    ...['<!DOCTYPE document [<!ENTITY x SYSTEM "https://example.invalid/">]><document><t>&x;</t></document>',
      "<document><t>broken", "<document>" + "<t>".repeat(70),
      "<document><t>" + "a".repeat(4200000) + "</t></document>"].map(xml =>
      packageXml({ ...wordParts, "word/document.xml": xml })),
  ]) await expect(extractOfficeText(bytes, WORD)).rejects.toMatchObject({ status: 400 });
  for (const name of ["old.doc", "old.xls", "macro.xlsm", "broken.xlsx"])
    await expect(readImportFile(new File(["legacy"], name))).rejects.toThrow(/PDF or paste/);
  expect(fetch).not.toHaveBeenCalled();
});

const drive = blankImportItem({ kind: "idea", category: "travel", title: "Drive Phoenix → Montgomery with Sean", checkIn: "2027-01-07" });
const lunch = blankImportItem({ kind: "idea", category: "food", title: "Lunch at Soup & Co.", checkIn: "2027-01-07", startTime: "12:00" });
const garden = blankImportItem({ kind: "idea", category: "sites", title: "京都庭園", checkIn: "2027-01-07", startTime: "12:00", departAt: "2027-01-07" });
function mockModel(items: unknown[]) {
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.json({
    status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items }) }] }],
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("batches mixed plans once, keeps uncertainty visible and writes only reviewed choices with shared originals", async () => {
  const cookie = await openTestSession();
  const fetch = mockModel([
    { ...drive, intent: "planned", sourceIndex: 0 },
    { ...lunch, intent: "planned", sourceIndex: 1 },
    { ...garden, intent: "tentative", sourceIndex: 1 },
    { ...garden, intent: "unclear", title: "Market", notes: "Handwriting unclear", checkIn: null, startTime: null, departAt: null, sourceIndex: 2 },
    { ...garden, intent: "tentative", sourceIndex: 3 },
  ]);
  const form = new FormData();
  form.append("image", new File([new Uint8Array(word)], "drive.docx"));
  form.append("image", new File([new Uint8Array(excel)], "food.xlsx"));
  form.append("image", new File([new Uint8Array([255,216,255,219])], "notes.jpg", { type: "image/jpeg" }));
  form.append("text", "Maybe 京都庭園");
  const before = await listTripDocuments();
  const response = await preview(new Request("http://local/api/import", { method: "POST", headers: {
    cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP,
  }, body: form }));
  expect(response.status).toBe(200);
  expect(fetch).toHaveBeenCalledOnce();
  const body = String(fetch.mock.calls[0]![1].body);
  for (const part of ["Drive with Sean", "Sheet: Meals", "input_image", "Source 3", "handwriting", "tentative"]) expect(body).toContain(part);
  expect(body).not.toMatch(/unsafe|Secret/);
  const { documents, items } = await response.json() as { documents: TripFolderDocument[]; items: ImportItem[] };
  expect(await listTripDocuments()).toEqual(before);
  expect(items.map(i => i.sourceDocumentId)).toEqual([0,1,1,2,3].map(i => documents[i]!.id));
  expect(items[0]).toMatchObject(drive);
  expect(items[1]).toMatchObject(lunch);
  expect(items[2]).toMatchObject({ checkIn: null, startTime: null, departAt: null });
  const entries = items.map((item,i) => ({ key: String(i), docId: item.sourceDocumentId!, item }));
  const context = { cities: [], trains: [], flights: [], stays: [], ideas: [] };
  const warnings = reviewWarnings(context, entries);
  expect(warnings.get("3")?.join()).toContain("Handwriting unclear");
  expect(warnings.get("4")?.join()).toContain("duplicate");
  const files = new FormData();
  files.set("source:" + documents[1]!.id, form.getAll("image")[1]!);
  await saveImport({ items: [items[1]!, items[2]!, items[4]!], documentIds: documents.map(d => d.id),
    waiting: false, approved: [], shareOriginals: [documents[1]!.id] }, files);
  const ideas = await listIdeas(null);
  expect(ideas.filter(i => i.title === garden.title)).toMatchObject([{ scheduledDate: null }]);
  expect(ideas.find(i => i.title === drive.title)).toBeUndefined();
  expect(ideas.find(i => i.title === lunch.title)).toMatchObject({ startTime: "12:00", documents: [{ name: "food.xlsx" }] });
  expect(reviewWarnings({ ...context, ideas }, entries).get("2")?.join()).toContain("already");
});

it("extracts forwarded Word and Excel together with separate attachment provenance", async () => {
  const primary = await addTripEmail({ text: "Here are the plans", name: "Trip" });
  const siblings = await Promise.all([addTripFile({ name: "plan.docx", mime: WORD, bytes: word }),
    addTripFile({ name: "plan.xlsx", mime: EXCEL, bytes: excel })]);
  const fetch = mockModel([{ ...drive, intent: "planned", attachmentIndex: 1 }, { ...lunch, intent: "planned", attachmentIndex: 2 }]);
  const doc = await extractDocumentUnit({ primary, siblings }, { sessionHash: "test" });
  expect(fetch).toHaveBeenCalledOnce();
  expect(doc?.extractedItems?.map(i => i.attachmentDocumentId)).toEqual(siblings.map(d => d.id));
  expect(doc?.status).toBe("waiting");
});

it("keeps explicit outline dates, relative days, meals and optional ideas separate offline", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const { previewImport } = await import("../src/lib/import-plan");
  const draft = await previewImport({ text: "Day 1 — 2027-01-07\nDrive Phoenix to Montgomery\n12:30 Lunch at Soup & Co.\nMaybe garden\nDay 2\nVisit the museum", sessionHash: "test" });
  expect(draft.items).toMatchObject([
    { category: "travel", checkIn: "2027-01-07", startTime: null },
    { category: "food", checkIn: "2027-01-07", startTime: "12:30" },
    { category: "sites", checkIn: null, notes: "Tentative\nDay 1" },
    { category: "sites", checkIn: null, notes: "Day 2" },
  ]);
  const primary = await addTripFile({ name: "outline.xlsx", mime: EXCEL, bytes: excel });
  const doc = await extractDocumentUnit({ primary, siblings: [] }, { sessionHash: "test" });
  expect(doc?.extractedItems).toMatchObject([
    { title: "Lunch at Soup & Co.", checkIn: "2027-01-07", startTime: "12:00" },
    { title: "Maybe 京都庭園", checkIn: null },
  ]);
});
