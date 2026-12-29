import { expect, it } from "vitest";
import { importItemSchema } from "../src/lib/contract";
import { applyStayYear, applyStayYears, parseHotelSheet, stayYearFromFilename } from "../src/lib/import-hotels";
import { blankImportItem } from "../src/lib/import-evidence";
import { prepareProposal } from "../src/lib/import-intent";
import { EXCEL } from "../src/lib/office";
import { extractOfficeText } from "../src/lib/office-text";
import { packageXml } from "./office-fixtures";

const sheet = (rows: string[]) => "Sheet: Lodging\n" + rows.join("\n");
const range = "A: Dates | B: Hotel | C: Nights |";
const hotel = blankImportItem({ kind: "hotel", title: "Example Inn", checkIn: "2032-01-10", checkOut: "2032-01-12" });

it("reads six planned stays with one explicit year confirmation and preserves room details", async () => {
  const ranges = ["8/28-8/31", "8/31–9/2", "9/2-9/5", "9/5-9/7", "9/7-9/9", "9/9-9/13"];
  const rows = [
    ["Dates", "City", "Hotel", "Breakfast?", "# of Nights", "# of Rooms", "Room Type", "Price", "Link"],
    ...ranges.map((r, i) => [r, "Town " + i, "Sample Hotel " + i, "TRUE", [3,2,3,2,2,4][i], "2", "Triple", "89999", "https://example.invalid/2030"]),
  ];
  const data = rows.map((values, i) => "<row>" + values.map((v,j) =>
    '<c t="inlineStr" r="' + String.fromCharCode(65+j) + (i+1) + '"><is><t>' + v + "</t></is></c>").join("") + "</row>").join("");
  const bytes = packageXml({
    "[Content_Types].xml": '<Types><Override PartName="/xl/workbook.xml" ContentType="' + EXCEL + '.main+xml"/></Types>',
    "xl/workbook.xml": '<workbook xmlns:r="urn:rels"><sheets><sheet name="Sheet1" r:id="s"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": "<worksheet><sheetData>" + data + "</sheetData></worksheet>",
  });
  const text = await extractOfficeText(bytes, EXCEL);
  const result = parseHotelSheet(text, {}, stayYearFromFilename("Sample itinerary_2026.docx"))!;
  expect(result.items).toHaveLength(6);
  expect(result.warnings).toHaveLength(1);
  for (const [i, item] of result.items.entries()) {
    expect(importItemSchema.parse(item)).toMatchObject({
      kind: "hotel", title: "Sample Hotel " + i, city: "Town " + i, yearRequired: true, proposedStay: true,
      checkIn: null, checkOut: null, confirmation: null, yearHint: 2026, url: null,
    });
    expect(item.notes).toMatch(/Rooms: 2\nRoom type: Triple\nBreakfast: Yes/);
    expect(item.optionalPlan).toBeUndefined();
  }
  expect(JSON.stringify(result)).not.toMatch(/89999|example\.invalid|2030/);
  const dates = applyStayYears(result.items, 2026);
  const days = ["08-28","08-31","09-02","09-05","09-07","09-09","09-13"];
  expect(dates.map(i => [i.checkIn, i.checkOut])).toEqual(ranges.map((_,i) => ["2026-"+days[i], "2026-"+days[i+1]]));
  expect(dates.every(i => i.yearRequired === false)).toBe(true);
  expect(result.items[0].checkIn).toBeNull();
  const edited = { ...dates[0], notes: "Keep this edit", sourceDocumentId: "source" };
  expect(applyStayYear(edited, 2027)).toMatchObject({ notes: edited.notes, checkIn: "2027-08-28", sourceDocumentId: "source" });
});

it("respects sparse separate columns, explicit dates, booking references and cancellations", () => {
  const result = parseHotelSheet(sheet([
    "A: City | C: Hotel Name | D: Check-in | E: Check Out | F: Confirmation # | G: Status | H: Breakfast?",
    "C: Inn A | D: 2031-11-30 | E: 2031-12-01 | F: ABC123 | H: 0 |",
    "C: Inn B | D: 2031/12/01 | E: 2031/12/04 | G: Confirmed |",
    "C: Inn C | D: 2031-12-04 | E: 2031-12-05 | F: CODE1 | G: Cancelled |",
  ]), {}, 2027)!;
  expect(result.items[0]).toMatchObject({ checkIn: "2031-11-30", checkOut: "2031-12-01", proposedStay: false, city: null, confirmation: "ABC123", notes: "Breakfast: No" });
  expect(result.items[1]).toMatchObject({ proposedStay: false, confirmation: null });
  expect(result.items[2]).toMatchObject({ optionalPlan: true, proposedStay: true });
  expect(applyStayYears(result.items, 2032)).toEqual(result.items);
});

it("recognizes day-first sheets, compact ranges, explicit year anchors and winter rollover per source", () => {
  const parsed = parseHotelSheet(sheet([range, "A: 29/12-02/01 | B: Oak |", "A: 02/01-04/01 | B: Ash |"]), {})!;
  const items = applyStayYears([...parsed.items, { ...parsed.items[1], sourceDocumentId: "other" }], 2029);
  expect(items.map(i => [i.checkIn, i.checkOut])).toEqual([["2029-12-29","2030-01-02"],["2030-01-02","2030-01-04"],["2029-01-02","2029-01-04"]]);
  const mixed = parseHotelSheet(sheet([range, "A: 8/28-31 | B: Ash |", "A: 12/30-1/2/2032 | B: Oak |"]), {})!;
  expect(applyStayYear(mixed.items[0], 2031).checkOut).toBe("2031-08-31");
  expect(mixed.items[1]).toMatchObject({ checkIn: "2031-12-30", checkOut: "2032-01-02" });
});

it("requires review for ambiguous order, mismatched nights, incomplete dates and leap days", () => {
  for (const raw of ["03/04-05/04", "8/31-8/28", "2/30-3/1", "2030-02-29–2030-03-01", "8/28", "5/5-5/5"]) {
    const result = parseHotelSheet(sheet([range, "A: " + raw + " | B: Oak |"]), {})!;
    expect(result.items[0]).toMatchObject({ optionalPlan: true, checkIn: null, checkOut: null });
    expect(result.warnings.length).toBeGreaterThan(0);
  }
  const { items } = parseHotelSheet(sheet([range, "A: 2/29-3/1 | B: Oak | C: 1", "A: 3/21–3/25 | B: Fir | C: 3"]), {})!;
  expect(applyStayYear(items[0], 2031).yearRequired).toBe(true);
  expect(applyStayYear(items[0], 2032).checkIn).toBe("2032-02-29");
  expect(items[1].optionalPlan).toBe(true);
  expect(items[1].notes).toMatch(/verify nights/);
});

it("avoids weak lodging and year signals", () => {
  for (const text of ["Dates | City | Hotel price\n9/12 | Coast | 5", "Hotel | Breakfast\nDiner | Yes",
    "Hotels near town", "Dates | Hotel\n8/28-8/31 | TBD", "Dates | Hotel\n8/28-8/31 | https://example.invalid"])
    expect(parseHotelSheet(sheet([text]), {})).toBeNull();
  for (const name of ["2028-2029.docx", "refB2026A.xlsx", "https://example.invalid/2026", "notes_120261.xlsx"])
    expect(stayYearFromFilename(name)).toBeUndefined();
  const result = parseHotelSheet(sheet([range, "A: 7/23-7/30 | B: Ash"]), { tripYear: 2030 }, 2031)!;
  expect(result.items[0].yearHint).toBeUndefined();
  expect(result.warnings[0]).toMatch(/disagree/);
});

it("keeps named plans and optional lodging as hotels, leaving booked stays and unbooked rail intact", () => {
  expect(prepareProposal(hotel, "planned")).toMatchObject({ ...hotel, proposedStay: true });
  expect(prepareProposal(hotel, "tentative")).toMatchObject({ ...hotel, proposedStay: true, optionalPlan: true });
  expect(prepareProposal(hotel, "booking")).toEqual(hotel);
  expect(prepareProposal({ ...hotel, kind: "train" }, "planned")).toMatchObject({ kind: "idea", category: "travel" });
});

it("checks nights again after applying a leap year, without treating dismissed stays as booked", () => {
  const result = parseHotelSheet(sheet([
    "A: Dates | B: Hotel | C: Nights | D: Status | E: Confirmation",
    "A: 2/28-3/1 | B: Ash | C: 1",
    "A: 3/1-3/4 | B: Other | C: 3 | D: Cancelled | E: ABC123",
  ]), {})!;
  expect(applyStayYear(result.items[0], 2031).optionalPlan).toBeUndefined();
  expect(applyStayYear(result.items[0], 2032)).toMatchObject({ optionalPlan: true, notes: expect.stringMatching(/^Check original:/) });
  expect(result.items[1]).toMatchObject({ confirmation: null, proposedStay: true, optionalPlan: true });
  expect(result.items[1].notes).toContain("ABC123");
  expect(parseHotelSheet(sheet(["Dates | Hotel", "8/28-8/31 | 12345"]), {})).toBeNull();
});

it("handles numeric whole counts and ignores payment footers without discarding later lodging", async () => {
  const rows = [
    ["Dates", "City", "Hotel", "Breakfast?", "# of Nights", "# of Rooms", "Room Type", "Price", "Per person", "Total", "Link"],
    ...["6/19-6/22", "6/22-6/24", "6/24-6/27", "6/27-6/29", "6/29-7/1", "7/1-7/5"].map((dates, i) =>
      [dates, "Town", "Lodge " + i, "TRUE", ["3.0", "2.000", "3.000", "2.0", "2.0", "4.0"][i], "2.0", "Twin", "123", "123", "123", "Link"]),
    [], ["", "", "", "", "", "", "", "", "Shared:", "$999"], [], ["Payments"],
    ["$999.00", "", "Group A:", "Due:", "Share:"],
    ["$99", "Fee", "$99", "$99", "$99"], ["$900"],
    ["900.00", "", "Group B:", "Paid:", "Share:", "", "Balance:"],
    ["", "", "Group C:", "Paid:", "Balance:"],
    [], ["7/5-7/7", "Port", "Beach Inn"],
    ["Hotel", "Check In", "Check Out"], ["Hill Lodge", "7/7", "7/8"],
  ];
  const xml = rows.map((row, i) => "<row>" + row.map((value, j) => {
    const ref = String.fromCharCode(65 + j) + (i + 1);
    if (!value) return "";
    if (/^\d+\.\d+$/.test(value)) return '<c r="' + ref + '"><v>' + value + '</v></c>';
    return '<c t="inlineStr" r="' + ref + '"><is><t>' + value + "</t></is></c>";
  }).join("") + "</row>").join("");
  const bytes = packageXml({
    "[Content_Types].xml": '<Types><Override PartName="/xl/workbook.xml" ContentType="' + EXCEL + '.main+xml"/></Types>',
    "xl/workbook.xml": '<workbook xmlns:r="urn:rels"><sheets><sheet name="Plan" r:id="s"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": "<worksheet><sheetData>" + xml + "</sheetData></worksheet>",
  });
  const parsed = parseHotelSheet(await extractOfficeText(bytes, EXCEL), {})!;
  const stays = applyStayYears(parsed.items, 2031);
  expect(stays.map(item => item.title)).toEqual(["Lodge 0", "Lodge 1", "Lodge 2", "Lodge 3", "Lodge 4", "Lodge 5", "Beach Inn", "Hill Lodge"]);
  expect(stays.slice(0, 6).every(item => !item.optionalPlan && !item.notes.includes("verify nights"))).toBe(true);
  expect(stays[0].notes).toContain("Nights: 3\nRooms: 2\n");
  expect(stays[5].checkOut).toEqual("2031-07-05");
});

it("retains real mismatches, fractional nights, and leap-year checks with decimal counts", () => {
  const { items } = parseHotelSheet(sheet([range,
    "A: 2/28-3/1 | B: Inn One | C: 1.000",
    "A: 3/1-3/4 | B: Inn Two | C: 3.01",
    "A: 3/4-3/7 | B: Inn Three | C: 2.0",
    "B: Inn Four | C: 3.000",
  ]), {})!;
  expect(items).toHaveLength(4);
  expect(items[0].optionalPlan).toBeUndefined();
  for (const item of applyStayYears(items, 2032).slice(0, 3))
    expect(item).toMatchObject({ optionalPlan: true, notes: expect.stringContaining("verify nights") });
  expect(items[3].notes).toContain("enter both stay dates");
});

it("keeps a dated hotel when optional counts are unknown and avoids importing price columns", () => {
  const { items } = parseHotelSheet(sheet([
    range + " D: Rooms | E: Price",
    "A: 11/25-11/27 | B: Park Inn | C: TBD | D: N/A | E: $350",
  ]), {})!;
  expect(items[0]).toMatchObject({ title: "Park Inn", kind: "hotel", stayRange: "11/25-11/27", notes: "" });
  expect(items[0].optionalPlan).toBeUndefined();
});
