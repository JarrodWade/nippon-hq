import { expect, it, vi } from "vitest";
import { POST as upload } from "../src/app/api/documents/route";
import { POST as retry } from "../src/app/api/documents/[id]/extract/route";
import { POST as save } from "../src/app/api/import/save/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { sql } from "../src/lib/db";
import { WORD } from "../src/lib/office";
import { packageXml, wordParts } from "./office-fixtures";
import { readHeaders, mutateHeaders, openTestSession } from "./helpers";
import type { ImportItem } from "../src/lib/contract";
import { sectionEvidence } from "../src/lib/import-diagnostics";
import { repeatedStayPlan } from "../src/lib/import-booking";
import { rollup } from "../src/lib/ai-rollup";
import { parseTripArchive } from "../src/lib/import-archive";

const p = (s: string) => "<w:p><w:r><w:t>" + s + "</w:t></w:r></w:p>";
const table = (rows: string[][]) =>
  "<w:tbl>" +
  rows.map((row) => "<w:tr>" + row.map((v) => "<w:tc>" + p(v) + "</w:tc>").join("") + "</w:tr>").join("") +
  "</w:tbl>";
const places = ["North", "South", "West", "Lake", "Hill", "Beach"];
const many = (n: number, content: string) => Array.from({ length: n }, () => content);
const body = [
  p("Sample trip archive"),
  p("Shared planning links"),
  table(Array.from({ length: 4 }, () => many(4, "Excluded"))),
  p("Trip Overview"),
  table([
    ["Dates", "Location", "Stay / Flight", "Confirmation #"],
    ["Mar 1 – Mar 3", "Travel (AAA → BBB → CCC)", "Sky", "PRIVATE"],
    ...places.map((v, i) => [
      "Mar " + (3 + i * 2) + " – Mar " + (5 + i * 2),
      v + " (2 nights)",
      v + " Inn (per plan)",
      "PRIVATE",
    ]),
    ["Mar 15", "Travel (CCC → BBB → AAA)", "Sky", "PRIVATE"],
  ]),
  p("Flights"),
  p("Outbound — Mar 1, 2032:"),
  p("AB 12: AAA 10:25 PM (T2) → BBB 4:20 AM, Seat 12C"),
  p("AB 034: BBB 5:30 AM → CCC 9:00 AM Mar 3, Seat 12A"),
  p("Return — Mar 15, 2032:"),
  p("AB 35: CCC 10:00 AM → BBB 12:00 PM"),
  p("AB 13: BBB 5:00 PM → AAA 4:00 PM"),
  p("Hotels (confirmed by email)"),
  p("1. West — West Inn (2 nights)"),
  p("Dates: Mar 7 – Mar 9, 2032 | Check-in: 4:00 PM | Check-out: 11:00 AM"),
  p("2. Beach — Beach Inn (2 nights)"),
  p("Dates: Mar 13 – Mar 15, 2032 | Check-in: 3:00 PM | Check-out: noon"),
  p("Room: 3 rooms, Twin"),
  p("Trains"),
  table([
    ["Date", "Train", "Route", "Details", "Reservation"],
    [
      "Mar 10, 2032",
      "Regional 2",
      "Lake Station 10:05 → Valley 11:00",
      "5 adults; car 1 seats 2A–2D, 3A; private",
      "PRIVATE",
    ],
    ["Mar 14, 2032", "Blue Express", "Beach 7:10 AM → Pier 8:20 AM", "3 adults; car 3", "PRIVATE"],
  ]),
  p("Dining"),
  table([
    ["Date", "Restaurant", "Details"],
    ["Mar 7, 2032, 7:00 PM", "Maple Grill, West", "PRIVATE"],
    ["Mar 13, 2032, 9:30 AM", "Cafe Luna, Beach", "PRIVATE"],
  ]),
  p("Email Log"),
  table(Array.from({ length: 10 }, () => many(4, "PRIVATE"))),
].join("");
const count = (body.match(/<w:p>/g) ?? []).length;
const bytes = packageXml({
  ...wordParts,
  "word/document.xml":
    '<w:document xmlns:w="urn:word"><w:body>' +
    body +
    p("PRIVATE").repeat(147 - count) +
    "</w:body></w:document>",
});

it("reads five archive tables, replaces failed checkpoints, preserves the connection and saves distinct services", async () => {
  const cookie = await openTestSession();
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], "Journey Archive 2032.docx", { type: WORD }));
  const api = "http://local/api/";
  const uploaded = await upload(
    new Request(api + "documents", {
      method: "POST",
      headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" },
      body: form,
    }),
  );
  const {
    document: { id },
  } = await uploaded.json();
  await sql("update trip_documents set extraction_status='failed', extraction_meta=$2::jsonb where id=$1", [
    id,
    JSON.stringify({ resume: { digest: "old", done: {}, failed: ["section-1"] } }),
  ]);
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  vi.stubEnv("XAI_API_KEY", "test");
  try {
    const response = await retry(
      new Request(api + "documents/" + id + "/extract", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: "{}",
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(200);
    const { document } = await response.json();
    const items: ImportItem[] = document.extractedItems;
    expect(mock).not.toHaveBeenCalled();
    expect(items).toHaveLength(14);
    expect(JSON.stringify(items)).not.toMatch(/PRIVATE|Excluded/);
    expect(document.sectionProgress).toBeUndefined();
    expect(
      (await sql("select extraction_meta ? 'resume' as old from trip_documents where id=$1", [id]))[0],
    ).toMatchObject({ old: false });
    expect(items.filter((x) => x.kind === "hotel" && !x.proposedStay).map((x) => x.title)).toEqual([
      "West Inn",
      "Beach Inn",
    ]);
    expect(items[2].checkInTime).toBe("16:00");
    expect(items[5].notes).toContain("Rooms: 3");
    const flights = items.filter((x) => x.kind === "flight");
    expect(flights.map((x) => x.departAt)).toEqual([
      "2032-03-01T22:25:00",
      "2032-03-03T05:30:00",
      "2032-03-15T10:00:00",
      "2032-03-15T17:00:00",
    ]);
    expect(flights[0].arriveAt).toBe("2032-03-03T04:20:00");
    expect(flights[3].arriveAt).toBe("2032-03-15T16:00:00");
    expect(items[10].notes).toContain("5 passengers");
    expect(items[11].notes).toContain("3 passengers");
    expect(items.slice(-2).map((x) => [x.kind, x.category, x.checkIn, x.startTime])).toEqual([
      ["idea", "food", "2032-03-07", "19:00"],
      ["idea", "food", "2032-03-13", "09:30"],
    ]);
    const other = {
      ...items[5],
      sectionKey: undefined,
      sourceDocumentId: "sheet",
      proposedStay: true,
      notes: "Rooms: 2",
    };
    expect(repeatedStayPlan(items[5], other)).toBe(true);
    expect(repeatedStayPlan(items[5], { ...other, checkOut: "2032-03-16" })).toBe(false);
    const get = async () =>
      (await bootstrap(new Request(api + "bootstrap", { headers: readHeaders(cookie) }))).json();
    const before = await get();
    const submit = (rows: ImportItem[]) =>
      save(
        new Request(api + "import/save", {
          method: "POST",
          headers: mutateHeaders(cookie),
          body: JSON.stringify({ documentIds: [id], items: rows, approved: [], waiting: true }),
        }),
      );
    expect((await submit(items)).status).toBe(400);
    const selected = items.map((i) => (i.kind === "flight" ? { ...i, participantIds: [before.me.id] } : i));
    expect((await submit(selected)).status).toBe(200);
    expect((await submit(selected)).status).toBe(200);
    const after = await get();
    for (const [field, n] of Object.entries({ stays: 6, flights: 4, trains: 2, ideas: 2 }))
      expect(after[field].length - before[field].length).toBe(n);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
it("exposes bounded failure counts only", () => {
  const evidence = sectionEvidence({
    timeout: 1,
    schema: 2,
    coverage: -1,
    booking: 123456,
    raw: "PRIVATE",
  } as never);
  expect(evidence).toEqual({ section_timeout: 1, section_schema: 2, section_booking: 10000 });
  const report = rollup([
    {
      at: new Date().toISOString(),
      kind: "outcome",
      feature: "document",
      status: "partial",
      traceId: "test",
      evidence,
    },
  ]);
  expect(report.rows[0].sectionIssues).toContain("schema 2");
  expect(parseTripArchive("Travel notes\nFlights", "Sample.docx")).toBeNull();
});
