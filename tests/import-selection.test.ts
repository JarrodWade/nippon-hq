import { expect, it } from "vitest";
import { repeatedStayPlan } from "@/lib/import-booking";
import { documentEntries } from "@/components/import-draft";
import type { TripFolderDocument } from "@/lib/contract";
import { reviewSelection } from "@/components/import-selection";
import { blankImportItem } from "@/lib/import-evidence";
import { bookingDocuments, ticketDocuments } from "@/lib/journey-reservations";

const ready = { disabled: false, check: false, auto: false };

it("keeps a preferred stay across bulk changes, including after a year edit creates an overlap", () => {
  const hotel = blankImportItem({
    kind: "hotel",
    title: "Harbor Inn",
    city: "Bay",
    checkIn: "2032-08-28",
    checkOut: "2032-08-31",
  });
  const sheet = { key: "a", docId: "a", item: { ...hotel, proposedStay: true, sourceDocumentId: "a" } };
  const archive = {
    key: "b",
    docId: "b",
    item: { ...hotel, sectionKey: "archive-overview", sourceDocumentId: "b" },
  };
  const entries = [sheet, archive];
  const options = [ready, ready];
  expect(reviewSelection(entries, {}, options).ready).toEqual(["b"]);
  expect(reviewSelection(entries, { a: true }, options).pickedArray).toEqual([true, false]);
  expect(reviewSelection(entries, { a: true, b: true }, options).pickedArray).toEqual([false, true]);
  expect(reviewSelection(entries, {}, [ready, { ...ready, disabled: true }]).ready).toEqual(["a"]);
  expect(
    reviewSelection([{ ...sheet, item: { ...sheet.item, proposedStay: false } }, archive], {}, options).ready,
  ).toEqual(["a", "b"]);
});

it("leaves checks, unavailable sources and optional ideas out of Select all", () => {
  const entries = ["flight", "train", "idea", "idea"].map((kind, i) => ({
    key: String(i),
    docId: "one",
    item: blankImportItem({
      kind: kind as "flight" | "train" | "idea",
      title: "Plan " + i,
      optionalPlan: i === 2,
    }),
  }));
  const flags = [{ ...ready, disabled: true }, { ...ready, check: true }, ready, ready];
  expect(reviewSelection(entries, { 0: true }, flags)).toMatchObject({
    check: [0, 1],
    ready: ["3"],
    optional: ["2"],
    pickedArray: [false, false, false, false],
  });
  expect(reviewSelection(entries, { 1: true }, flags).pickedArray).toEqual([false, true, false, false]);
});

it("shows only explicitly viewable tickets on cards, retaining private originals for offline selection", () => {
  const file = { id: "source", name: "Input", mime: "application/pdf" };
  const ticket = { ...file, id: "boarding" };
  const reservation = {
    id: "one",
    bookerId: "member",
    revision: "r",
    riders: [],
    canManage: true,
    canView: true,
    originals: [file],
    documents: [ticket],
  };
  const row = {
    id: "stay",
    documents: [file],
    reservations: [
      reservation,
      { ...reservation, id: "two", canView: false, documents: [{ ...file, id: "other" }] },
    ],
  };
  expect(ticketDocuments(row)).toEqual([ticket]);
  expect(bookingDocuments(row)).toEqual([ticket, file]);
});

it("pairs a hotel schedule with its email even without an archive and preserves independent tickets", () => {
  const plan = blankImportItem({
    kind: "hotel",
    title: "North Inn",
    city: "Bay",
    proposedStay: true,
    checkIn: "2031-03-09",
    checkOut: "2031-03-11",
    sourceDocumentId: "pdf",
  });
  const email = { ...plan, proposedStay: false, confirmation: "A", sourceDocumentId: "email" };
  expect(repeatedStayPlan(plan, email)).toBe(true);
  expect(repeatedStayPlan({ ...plan, confirmation: "B" }, email)).toBe(false);
  expect(repeatedStayPlan({ ...plan, targetId: "new" }, email)).toBe(false);
  expect(repeatedStayPlan({ ...plan, checkOut: "2031-03-12" }, email)).toBe(false);
});

it("does not move a passenger edit when two tickets for the same service are reordered", () => {
  const leg = blankImportItem({ kind: "flight", title: "Test Air", departAt: "2031-03-09T08:30:00" });
  const keys = (names: string[]) =>
    documentEntries({
      id: "doc",
      extractedItems: names.map((travelers) => ({ ...leg, travelers })),
    } as TripFolderDocument).map((e) => e.key);
  expect(keys(["River", "Bay"])).toEqual(keys(["Bay", "River"]).reverse());
});
