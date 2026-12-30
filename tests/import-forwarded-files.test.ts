import { afterEach, expect, it, vi } from "vitest";
import { POST as preview } from "../src/app/api/import/route";
import { blankImportItem, extractDocumentUnit } from "../src/lib/document-extract";
import { EXCEL, WORD } from "../src/lib/office";
import { pdfWithText } from "../src/lib/pdf-text";
import { addTripEmail, addTripFile, getTripDocument } from "../src/lib/trip-documents";
import { openTestSession, readHeaders } from "./helpers";
import { packageXml, wordParts } from "./office-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function lodging() {
  const rows = [["Dates", "Hotel"], ["8/29-9/2", "Maple Lodge"]];
  const xml = rows.map((row, n) => "<row>" + row.map((v, i) =>
    `<c r="${"AB"[i]}${n + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join("") + "</row>").join("");
  const bytes = packageXml({
    "[Content_Types].xml": `<Types><Override PartName="/xl/workbook.xml" ContentType="${EXCEL}.main+xml"/></Types>`,
    "xl/workbook.xml": '<workbook xmlns:r="urn:rels"><sheets><sheet name="Lodging" r:id="s"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${xml}</sheetData></worksheet>`,
  });
  return addTripFile({ name: "Lodging.xlsx", mime: EXCEL, bytes });
}

function reply(items: unknown[]) {
  return Response.json({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items, skip: [] }) }] }],
  });
}

const ticket = blankImportItem({ kind: "idea", category: "events", title: "Museum entry", checkIn: "2032-09-04" });
const sheetStay = { kind: "hotel", title: "Maple Lodge", checkIn: null, checkOut: null, yearRequired: true, stayRange: "8/29-9/2" };

it("keeps a forwarded spreadsheet out of the booking prompt and preserves the email and second attachment", async () => {
  const primary = await addTripEmail({ text: "Hotel reservation: Bay Inn\nCheck-in: 2032-09-03\nCheckout: 2032-09-05" });
  const sheet = await lodging();
  const photo = await addTripFile({ name: "ticket.jpg", mime: "image/jpeg", bytes: Buffer.from([255,216,255,219,1]) });
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => reply([
    { ...blankImportItem({ kind: "hotel", title: "Bay Inn", checkIn: "2032-09-03", checkOut: "2032-09-05" }), attachmentIndex: null },
    { ...ticket, title: "Spurious duplicate", attachmentIndex: 1 },
    { ...ticket, attachmentIndex: 2 },
  ]));
  vi.stubGlobal("fetch", fetch);
  const result = await extractDocumentUnit({ primary, siblings: [sheet, photo] }, { sessionHash: "forwarded" });
  expect(fetch).toHaveBeenCalledOnce();
  const request = String(fetch.mock.calls[0]![1].body);
  expect(request).toContain("Bay Inn");
  expect(request).toContain("Attachment 2");
  expect(request).not.toMatch(/Maple Lodge|Attachment 1|8\/29-9\/2/);
  expect(result?.extractedItems).toMatchObject([
    { title: "Bay Inn", attachmentDocumentId: null },
    { ...sheetStay, attachmentDocumentId: sheet.id },
    { title: ticket.title, attachmentDocumentId: photo.id },
  ]);
  expect(result?.extractionStatus).toBe("needs_attention");
  expect((await getTripDocument(sheet.id))?.extractionWarnings?.join()).toMatch(/year/i);
});

it("preserves a forwarded spreadsheet if the separate booking request fails", async () => {
  const primary = await addTripEmail({ text: "Flight confirmation UA 42 PHX → LAX" });
  const sheet = await lodging();
  vi.stubEnv("XAI_API_KEY", "mock");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
  const result = await extractDocumentUnit({ primary, siblings: [sheet] }, { sessionHash: "partial" });
  expect(result).toMatchObject({ extractionStatus: "needs_attention", extractedItems: [sheetStay] });
  expect(result?.extractionWarnings?.join()).toMatch(/rest of the email/);
});

it("keeps the completed stays when there is no time for another model request", async () => {
  const primary = await addTripEmail({ text: "Flight confirmation UA 42 PHX → LAX" });
  const sheet = await lodging();
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const result = await extractDocumentUnit({ primary, siblings: [sheet] }, { sessionHash: "deadline", deadline: 0 });
  expect(result).toMatchObject({ extractionStatus: "needs_attention", extractedItems: [sheetStay] });
  expect(result?.extractionWarnings?.join()).toMatch(/rest of the email/);
  expect(fetch).not.toHaveBeenCalled();
});

it("uses the attachment's own checkpoint for a forwarded Word itinerary", async () => {
  const primary = await addTripEmail({ text: "See attached." });
  const rows = [["Date", "Activity"], ["2032-09-08", "Visit Garden"]];
  const table = rows.map(row => "<w:tr>" + row.map(cell =>
    `<w:tc><w:p><w:r><w:t>${cell}</w:t></w:r></w:p></w:tc>`).join("") + "</w:tr>").join("");
  const bytes = packageXml({
    ...wordParts,
    "word/document.xml": `<w:document xmlns:w="urn:word"><w:body><w:tbl>${table}</w:tbl></w:body></w:document>`,
  });
  const file = await addTripFile({ name: "Trip.docx", mime: WORD, bytes });
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(async () => reply([{ line: 1, type: "sites", title: "Visit Garden", city: "", optional: false }]));
  vi.stubGlobal("fetch", fetch);
  for (const force of [false, true]) {
    const doc = await extractDocumentUnit({ primary, siblings: [file] }, { sessionHash: "word", force });
    expect(doc?.sectionProgress).toMatchObject({ total: 1, completed: 1 });
    expect(doc?.extractedItems).toMatchObject([
      { kind: "idea", title: "Visit Garden", checkIn: "2032-09-08", attachmentDocumentId: file.id },
    ]);
    expect((await getTripDocument(file.id))?.sectionProgress).toMatchObject({ completed: 1 });
  }
  expect(fetch).toHaveBeenCalledOnce();
});

it("reads a PDF with only a searchable footer visually on quick import and forwarded mail", async () => {
  const cookie = await openTestSession();
  const bytes = pdfWithText("Page 1 of 1");
  const primary = await addTripEmail({ text: "See attached." });
  const file = await addTripFile({ name: "Scan.pdf", mime: "application/pdf", bytes });
  const calls: string[] = [];
  vi.stubEnv("XAI_API_KEY", "mock");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push(url.split("/").at(-1)!);
    if (url.endsWith("/files")) return Response.json({ id: "scan-id" });
    if (url.endsWith("/files/scan-id")) return Response.json({ deleted: true });
    const request = String(init.body);
    expect(request).toContain("Page 1 of 1");
    expect(request).toContain("scan-id");
    return reply([{ ...ticket, sourceIndex: 0, attachmentIndex: 1 }]);
  });
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], file.name, { type: file.mime }));
  const response = await preview(new Request("http://local/api/import", {
    method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body,
  }));
  expect((await response.json()).items).toMatchObject([{ title: ticket.title }]);
  const result = await extractDocumentUnit({ primary, siblings: [file] }, { sessionHash: "scan" });
  expect(result?.extractedItems).toMatchObject([{ title: ticket.title, attachmentDocumentId: file.id }]);
  expect(calls).toEqual(["files", "responses", "scan-id", "files", "responses", "scan-id"]);
});
