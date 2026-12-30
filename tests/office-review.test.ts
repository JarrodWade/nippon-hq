import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { POST as upload } from "../src/app/api/documents/route";
import { POST as retry } from "../src/app/api/documents/[id]/extract/route";
import { POST as preview } from "../src/app/api/import/route";
import { POST as save } from "../src/app/api/import/save/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import type { Bootstrap, ImportItem, TripFolderDocument } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { applyStayYears } from "../src/lib/import-hotels";
import { EXCEL, WORD } from "../src/lib/office";
import { batchNames, officeProposal } from "../src/lib/office-proposals";
import { runWithTrip } from "../src/lib/trip-context";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";
import { completed, messageOutput } from "./stub";
import { packageXml, wordParts } from "./office-fixtures";

let cookie: string;
beforeAll(async () => {
  cookie = await openTestSession();
  await sql("update trips set start_date=null, end_date=null where id=$1", [TEST_TRIP]);
  await sql("update cities set start_date=null where trip_id=$1", [TEST_TRIP]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const api = "http://local/api/";
const getTrip = async (): Promise<Bootstrap> =>
  (await bootstrap(new Request(api + "bootstrap", { headers: readHeaders(cookie) }))).json();
const sheetName = "Lodging.xlsx";
const wordName = "Journey Aug 26 – Sep 13, 2032.docx";
const rows = [
  ["Dates", "City", "Hotel", "Breakfast?", "# of Nights", "# of Rooms", "Room Type", "Link"],
  ...["8/28-8/31", "8/31-9/2", "9/2-9/5", "9/5-9/7", "9/7-9/9", "9/9-9/13"].map((date, i) => [
    date,
    "Example Town " + i,
    "Synthetic Inn " + i,
    "Yes",
    [3, 2, 3, 2, 2, 4][i],
    "2",
    "Twin",
    "https://example.invalid/2039",
  ]),
];
const data = rows
  .map(
    (row, i) =>
      "<row>" +
      row
        .map(
          (v, j) =>
            '<c t="inlineStr" r="' +
            String.fromCharCode(65 + j) +
            (i + 1) +
            '"><is><t>' +
            v +
            "</t></is></c>",
        )
        .join("") +
      "</row>",
  )
  .join("");
const workbook = packageXml({
  "[Content_Types].xml":
    '<Types><Override PartName="/xl/workbook.xml" ContentType="' + EXCEL + '.main+xml"/></Types>',
  "xl/workbook.xml":
    '<workbook xmlns:r="urn:rels"><sheets><sheet name="Lodging" r:id="s"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels":
    '<Relationships><Relationship Id="s" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/worksheets/sheet1.xml": "<worksheet><sheetData>" + data + "</sheetData></worksheet>",
});
const paragraphs = Array.from({ length: 17 }, (_, i) => [
  "Day " + (i + 1) + " • " + (i < 4 ? "8/" + (28 + i) : "9/" + (i - 3)),
  "Hotel (TBD)",
  ...Array.from({ length: 9 }, (_, j) => "Gallery " + i + "-" + j),
]).flat();
const itinerary = packageXml({
  ...wordParts,
  "word/document.xml":
    '<w:document xmlns:w="urn:word"><w:body>' +
    [...paragraphs, "ORIGINAL ITINERARY", "Gallery obsolete"]
      .map((line) => "<w:p><w:r><w:t>" + line + "</w:t></w:r></w:p>")
      .join("") +
    "</w:body></w:document>",
});
function request(path: string, together = true) {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(workbook)], sheetName, { type: EXCEL }));
  if (together) form.append("file", new File([new Uint8Array(itinerary)], wordName, { type: WORD }));
  return new Request(api + path, {
    method: "POST",
    headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" },
    body: form,
  });
}
async function reread(id: string, session = cookie) {
  const response = await retry(
    new Request(api + "documents/" + id + "/extract", {
      method: "POST",
      headers: mutateHeaders(session),
      body: "{}",
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, doc: (await response.json()).document as TripFolderDocument };
}
function provider(failFirst: boolean) {
  let failures = failFirst ? 2 : 0;
  vi.stubEnv("XAI_API_KEY", "fixture");
  const mock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    const lines = JSON.parse(body.input.at(-1).content) as [number, string, string][];
    if (failures && lines.some(([, text]) => text === "Gallery 0-0")) {
      failures--;
      throw new DOMException("timeout", "TimeoutError");
    }
    const items = lines
      .filter(([, text]) => text.startsWith("Gallery"))
      .map(([line, title]) => ({ line, title, type: "sites", city: "", optional: false }));
    const skip = lines.filter(([, text]) => !text.startsWith("Gallery")).map(([line]) => line);
    return Response.json(completed([messageOutput(JSON.stringify({ items, skip }))]));
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

it("re-reads stored files independently, resumes a timeout and requires explicit year review before save", async () => {
  const before = await getTrip();
  const uploaded = await upload(request("documents"));
  expect(uploaded.status).toBe(200);
  const [sheet, word] = (await uploaded.json()).documents as TripFolderDocument[];
  const other = await openTestSession("Joel");
  expect((await reread(sheet.id, other)).status).toBe(404);
  expect(
    await runWithTrip({ tripId: TEST_TRIP, user: { id: "m-joel", name: "Fixture" }, role: "member" }, () =>
      batchNames(sheet.id),
    ),
  ).toEqual([]);
  // Simulate old stored results. Re-read must use the originals in place.
  await sql(
    "update trip_documents set extraction_status='failed',extraction_error='xAI timed out' where id=$1",
    [word.id],
  );
  await sql("update trip_documents set extraction_status='needs_attention' where id=$1", [sheet.id]);
  const mock = provider(true);
  const hotel = await reread(sheet.id);
  expect(hotel.doc.extractedItems).toHaveLength(6);
  expect(
    hotel.doc.extractedItems?.every(
      (i) => i.yearRequired && i.yearHint === 2032 && i.proposedStay && !i.checkIn,
    ),
  ).toBe(true);
  expect(mock).not.toHaveBeenCalled();
  const partial = await reread(word.id);
  expect(partial.doc.sectionProgress?.failed).toBe(1);
  expect(partial.doc.extractionStatus).toBe("needs_attention");
  expect(JSON.stringify(partial.doc)).not.toContain('"resume"');
  const count = mock.mock.calls.length;
  const done = await reread(word.id);
  expect(mock).toHaveBeenCalledTimes(count + 1);
  expect(done.doc.sectionProgress).toMatchObject({ failed: 0, pending: 0 });
  expect(done.doc.extractedItems).toHaveLength(153);
  expect(
    done.doc.extractedItems?.every((i) => i.checkIn?.startsWith("2032-") && i.sourceDocumentId === word.id),
  ).toBe(true);
  expect((await getTrip()).stays).toEqual(before.stays);
  const commit = (items: ImportItem[]) =>
    save(
      new Request(api + "import/save", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ items, documentIds: [sheet.id, word.id], waiting: true, approved: [] }),
      }),
    );
  expect((await commit(hotel.doc.extractedItems!)).status).toBe(400);
  const items = [...applyStayYears(hotel.doc.extractedItems!, 2032), ...done.doc.extractedItems!];
  expect(Buffer.byteLength(JSON.stringify(items))).toBeLessThan(1_000_000);
  const saved = await commit(items);
  const receipt = await saved.json();
  expect(saved.status, JSON.stringify(receipt)).toBe(200);
  const after = await getTrip();
  expect(after.stays.filter((s) => s.proposedStay)).toHaveLength(6);
  expect(after.ideas.filter((i) => i.title.startsWith("Gallery "))).toHaveLength(153);
  expect((await commit(items)).status).toBe(200);
  expect((await getTrip()).stays).toHaveLength(after.stays.length);
  const id = String(receipt.changeId);
  const undone = await undo(
    new Request(api + "changes/" + id + "/undo", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: "{}",
    }),
    { params: Promise.resolve({ id }) },
  );
  expect(undone.status).toBe(200);
  const restored = await getTrip();
  expect(restored.stays).toEqual(before.stays);
  expect(restored.ideas).toEqual(before.ideas);
});

it("keeps unrelated uploads separate and maps direct preview sources without publishing originals", async () => {
  const mock = provider(false);
  const alone = await preview(request("import", false));
  expect(alone.status).toBe(200);
  expect((await alone.json()).items[0].yearHint).toBeUndefined();
  expect(mock).not.toHaveBeenCalled();
  const before = await getTrip();
  const result = await preview(request("import"));
  expect(result.status).toBe(200);
  const { documents, items, sectionProgress } = (await result.json()) as {
    documents: TripFolderDocument[];
    items: ImportItem[];
    sectionProgress: { failed: number };
  };
  expect(items).toHaveLength(159);
  expect(
    items.slice(0, 6).every((item) => item.sourceDocumentId === documents[0].id && item.yearHint === 2032),
  ).toBe(true);
  expect(items.slice(6).every((item) => item.sourceDocumentId === documents[1].id)).toBe(true);
  expect(sectionProgress.failed).toBe(0);
  expect((await getTrip()).documents).toEqual(before.documents);
});

it("warns on mixed workbooks, retains explicit visits and withholds conflicting years", async () => {
  const text = [
    "Sheet: Hotels",
    "A: Dates | B: Hotel",
    "A: 8/28-8/31 | B: Example Inn",
    "Sheet: Suggestions",
    "A: Visit Example Garden",
    "A: Guest code 123456",
    "A: Contact guest@example.invalid",
  ].join("\n");
  const result = await officeProposal({
    name: "Hotels.xlsx",
    mime: EXCEL,
    text,
    dates: { windowStart: "2030-08-28" },
    batch: ["Tour 2032.docx"],
    sessionHash: "test",
    feature: "import",
  });
  expect(result?.items).toMatchObject([
    { kind: "hotel", yearRequired: true, checkIn: null },
    { kind: "idea", title: "Visit Example Garden", optionalPlan: true },
  ]);
  expect(result?.items[0].yearHint).toBeUndefined();
  expect(result?.warnings.join(" ")).toMatch(/other rows/i);
  expect(result?.warnings.join(" ")).toMatch(/different years/i);
  expect(JSON.stringify(result)).not.toMatch(/123456|@/);
  const ambiguous = await officeProposal({
    name: "Hotels.xlsx", mime: EXCEL, text, dates: { windowStart: "2030-08-28" },
    batch: ["Tour 2030-2031.docx"], sessionHash: "test", feature: "import",
  });
  expect(ambiguous?.items[0].yearHint).toBeUndefined();
});

it("never borrows a year from a separate upload and never runs sections after the shared deadline", async () => {
  const mock = provider(false);
  await upload(request("documents"));
  const solo = (await (await upload(request("documents", false))).json()).document as TripFolderDocument;
  expect(await batchNames(solo.id)).toEqual([sheetName]);
  expect((await reread(solo.id)).doc.extractedItems?.every((i) => i.yearRequired && !i.yearHint)).toBe(true);
  const section = await officeProposal({
    name: wordName,
    mime: WORD,
    text: paragraphs.join("\n"),
    dates: {},
    deadline: performance.now() - 1,
    feature: "document",
    sessionHash: "synthetic",
  });
  expect(section?.progress?.completed).toBe(0);
  expect(section?.progress?.pending).toBeGreaterThan(0);
  expect(mock).not.toHaveBeenCalled();
});
