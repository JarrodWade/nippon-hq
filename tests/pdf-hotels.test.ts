import { afterEach, expect, it, vi } from "vitest";
import { POST as upload } from "../src/app/api/documents/route";
import { POST as retry } from "../src/app/api/documents/[id]/extract/route";
import { POST as preview } from "../src/app/api/import/route";
import type { ImportItem } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { applyStayYears } from "../src/lib/import-hotels";
import { officeProposal } from "../src/lib/office-proposals";
import { pdfWithText, readImportPdf } from "../src/lib/pdf-text";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

const dates = ["8/28-8/31", "8/31-9/2", "9/2-9/5", "9/5-9/7", "9/7-9/9", "9/9-9/13"];
// Paint in column order, with a link annotation and independently positioned
// date fragments. Native text order cannot recover the association.
function pdf(first = dates[0], centered = false, lines?: string[]) {
  const runs: string[] = [];
  function put(text: string, x: number, y: number) {
    runs.push("BT /F1 9 Tf " + x + " " + y + " Td (" + text + ") Tj ET");
  }
  const xs = [20, 110, 190, 375, 440, 500];
  ["Dates", "City", "Hotel", "Breakfast?", "Nights", "Link"].forEach((s, i) =>
    put(s, xs[i] + (centered ? [30, 30, 75, 10, 10, 0][i] : 0), 550));
  for (let i = 0; i < dates.length; i++) {
    const y = 520 - i * 32;
    if (i === 1) { put("8/31-", 20, y); put("9/2", 20, y - 10); }
    else if (i === 2) { put("9/2", 20, y); put("-9/5", 37, y); }
    else put(i ? dates[i] : first, 20, y);
  }
  for (let i = 0; i < dates.length; i++) {
    const y = 520 - i * 32;
    put("Town " + i, 110, y);
    put("TRUE", 375, y);
    put("Open", 500, y);
  }
  put("$999", 20, 260);
  put("Payment summary", 190, 260);
  for (let i = 5; i >= 0; i--) {
    const y = 520 - i * 32;
    put("Example Lodge " + i, 190, y);
    if (i === 4) put("West Wing", 190, y - 11);
  }
  if (lines) {
    runs.length = 0;
    lines.forEach((line, i) => put(line, 10, 570 - i * 16));
  }
  const stream = runs.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 600] /Contents 4 0 R /Annots [6 0 R] /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + stream.length + " >> stream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [190 545 310 563] /A << /S /URI /URI (https://example.invalid/2099) >> >>",
  ];
  let body = "%PDF-1.4\n";
  let index = "xref\n0 7\n0000000000 65535 f \n";
  for (const [i, obj] of objects.entries()) {
    index += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += (i + 1) + " 0 obj " + obj + " endobj\n";
  }
  return Buffer.from(body + index + "trailer << /Size 7 /Root 1 0 R >>\nstartxref\n" + body.length + "\n%%EOF");
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("keeps printed years, ignores hyperlink years, and leaves tickets on the native path", async () => {
  const result = await readImportPdf(pdf("8/28/2032-8/31/2032", true));
  const plan = await officeProposal({ ...result, name: "Plan.pdf", mime: "application/pdf", dates: {}, sessionHash: "test", feature: "import" });
  expect(plan?.items).toHaveLength(6);
  expect(plan?.items[0]).toMatchObject({ checkIn: "2032-08-28", checkOut: "2032-08-31" });
  expect(plan?.items[1].yearRequired).toBe(true);
  expect(JSON.stringify(plan)).not.toMatch(/2099|Payment|TRUE|999/);
  const ticket = await readImportPdf(pdfWithText("Boarding pass Flight Number ZZ123 Hotel Dates City"));
  expect(ticket.pdfSheet).toBeUndefined();
  expect(ticket.text).toContain("ZZ123");
});

it("uses the same reviewable yearless ranges for direct PDF import and Documents reprocessing", async () => {
  const cookie = await openTestSession();
  await sql("update trips set start_date=null, end_date=null where id=$1", [TEST_TRIP]);
  await sql("update cities set start_date=null where trip_id=$1", [TEST_TRIP]);
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(() => { throw new Error("Unexpected network call"); });
  vi.stubGlobal("fetch", fetch);
  function request(path: string) {
    const body = new FormData();
    body.append("file", new File([new Uint8Array(pdf())], "Plan 2032.pdf", { type: "application/pdf" }));
    return new Request("http://local/api/" + path, { method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body });
  }
  const direct = await preview(request("import"));
  expect(direct.status).toBe(200);
  const uploaded = await upload(request("documents"));
  const [{ id }] = (await uploaded.json()).documents;
  await sql("update trip_documents set extraction_status='needs_attention' where id=$1", [id]);
  const reread = await retry(new Request("http://local/api/documents/" + id + "/extract", {
    method: "POST", headers: mutateHeaders(cookie), body: "{}",
  }), { params: Promise.resolve({ id }) });
  expect(reread.status).toBe(200);
  for (const items of [(await direct.json()).items, (await reread.json()).document.extractedItems] as ImportItem[][]) {
    expect(items.map(i => i.stayRange)).toEqual(dates);
    for (const [index, item] of items.entries()) expect(item).toMatchObject({
      kind: "hotel", yearRequired: true, yearHint: 2032, proposedStay: true, checkIn: null,
      title: "Example Lodge " + index + (index === 4 ? " West Wing" : ""),
    });
    const stays = applyStayYears(items, 2032);
    expect(stays[1]).toMatchObject({ checkIn: "2032-08-31", checkOut: "2032-09-02" });
    expect(stays[5].checkOut).toBe("2032-09-13");
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("preserves a year on only one endpoint and asks to review a clipped checkout", async () => {
  async function first(date: string) {
    const result = await readImportPdf(pdf(date));
    const plan = await officeProposal({ ...result, name: "Plan.pdf", mime: "application/pdf", dates: {}, sessionHash: "test", feature: "import" });
    expect(plan?.items).toHaveLength(6);
    return plan?.items[0];
  }
  expect(await first("8/28-8/31/2032")).toMatchObject({ checkIn: "2032-08-28", checkOut: "2032-08-31" });
  expect(await first("8/28-")).toMatchObject({ optionalPlan: true, checkIn: null, checkOut: null });
});

it("recognizes a standalone text archive PDF on direct and stored paths without sending it to a model", async () => {
  const cookie = await openTestSession();
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(() => { throw new Error("Unexpected model call"); });
  vi.stubGlobal("fetch", fetch);
  const bytes = pdf(undefined, false, [
    "Example 2032", "Trip Overview", "Dates | Location | Stay / Flight | Confirmation",
    "Mar 9 - Mar 12 | Bay | Example Inn | SECRET", "Dining", "Mar 10 | Cafe Test, Bay",
  ]);
  function request(path: string) {
    const body = new FormData();
    body.append("file", new File([new Uint8Array(bytes)], "Trip 2032.pdf", { type: "application/pdf" }));
    return new Request("http://local/api/" + path, { method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body });
  }
  const direct = await preview(request("import"));
  const uploaded = await upload(request("documents"));
  const [{ id }] = (await uploaded.json()).documents;
  await sql("update trip_documents set extraction_status='needs_attention' where id=$1", [id]);
  const reread = await retry(new Request("http://local/api/documents/" + id + "/extract", {
    method: "POST", headers: mutateHeaders(cookie), body: "{}",
  }), { params: Promise.resolve({ id }) });
  for (const items of [(await direct.json()).items, (await reread.json()).document.extractedItems]) {
    expect(items).toMatchObject([
      { kind:"hotel",title:"Example Inn",checkIn:"2032-03-09",checkOut:"2032-03-12" },
      { kind:"idea",title:"Cafe Test",checkIn:"2032-03-10" },
    ]);
    expect(JSON.stringify(items)).not.toContain("SECRET");
  }
  expect(fetch).not.toHaveBeenCalled();
});
