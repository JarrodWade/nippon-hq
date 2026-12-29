import { describe, expect, it } from "vitest";
import type { TripFolderDocument } from "../src/lib/contract";
import { blankImportItem } from "../src/lib/import-evidence";
import { applyReviewYear, changeKind, documentEntries, legacyHotel, rangeInNotes,
  sectionSummary, unfinished, yearSuggestion } from "../src/components/import-draft";

const old = (range = "8/31–9/2") => blankImportItem({
  kind: "idea", title: "Green Inn", category: "sites", city: "Kyoto", notes: range + " · Breakfast · 2 nights",
  url: "https://example.test/2029", sourceDocumentId: "one",
});
const workbook = { id: "one", name: "Hotels.xlsx", kind: "file", mime: "", extractedItems: [old()] } as TripFolderDocument;

describe("reviewing hotel ranges", () => {
  it("lets the reviewer recover an old Site without carrying over inferred times or booking claims", () => {
    expect(legacyHotel(old(), workbook)).toBe(true);
    const converted = changeKind({ ...old(), startTime: "08:30", confirmation: "synthetic" }, "hotel");
    expect(converted).toMatchObject({
      kind: "hotel", proposedStay: true, yearRequired: true, checkIn: null, checkOut: null,
      stayRange: "8/31-9/2", startTime: null, confirmation: null, sourceDocumentId: "one",
      notes: old().notes, url: old().url,
    });
    expect(changeKind({ ...converted, notes: "private", confirmation: "only me" }, "idea")).toMatchObject({
      kind: "idea", notes: "", url: null, confirmation: null, stayRange: undefined, yearRequired: undefined,
    });
  });

  it("ignores links, malformed ranges and ambiguous pairs and keeps explicit date edits", () => {
    for (const text of ["https://example.test/8/31-9/2", "8/31-9/2 or 9/3-9/6", "2/31-3/1", "8/28-8/28"]) {
      expect(rangeInNotes(text)).toBeUndefined();
    }
    expect(changeKind({ ...old(), checkIn: "2034-08-31", checkOut: "2034-09-02" }, "hotel"))
      .toMatchObject({ checkIn: "2034-08-31", checkOut: "2034-09-02", yearRequired: undefined });
  });

  it("suggests a single year only, applies it explicitly per source, and handles New Year", () => {
    const entries = [
      ...documentEntries({ ...workbook, extractedItems: [old("12/31–1/1"), old("1/1–1/4")] }),
      ...documentEntries({ ...workbook, id: "two", extractedItems: [old("1/7–1/9")] }),
    ].map(e => ({ ...e, item: changeKind(e.item, "hotel") }));
    expect(yearSuggestion(entries)).toBeUndefined();
    const hinted = entries.map(e => ({ ...e, item: { ...e.item, yearHint: 2032 } }));
    expect(yearSuggestion(hinted)).toBe(2032);
    hinted[0].item.yearHint = 2033;
    expect(yearSuggestion(hinted)).toBeUndefined();
    expect(yearSuggestion([...hinted.slice(1), ...entries])).toBeUndefined();
    expect(entries.every(e => !e.item.checkIn)).toBe(true);
    const rows = applyReviewYear(entries, 2032);
    expect(entries.map(e => rows[e.key].checkIn)).toEqual(["2032-12-31", "2033-01-01", "2032-01-07"]);
    expect(rows[entries[0].key].checkOut).toBe("2033-01-01");
    expect(Object.values(rows).every(row => row.proposedStay && !row.yearRequired)).toBe(true);
  });
});

it("anchors edits to their source and section when a retry fills an earlier gap", () => {
  const progress = { completed: 2, failed: 1, pending: 1, total: 4 };
  expect(unfinished(progress)).toBe(true);
  expect(sectionSummary(progress)).toBe("2 of 4 sections read · 1 failed · 1 left");
  const row = { ...old(), sectionKey: "B" };
  const before = documentEntries({ ...workbook, extractedItems: [row, row] });
  const after = documentEntries({ ...workbook, extractedItems: [{ ...row, sectionKey: "A" }, row, row] });
  const more = documentEntries({ ...workbook, extractedItems: [{ ...row, title: "Different" }, row, row] });
  expect(more.slice(1)).toEqual(before);
  expect(after.slice(1)).toEqual(before);
  expect(new Set(after.map(e => e.key)).size).toBe(3);
});
