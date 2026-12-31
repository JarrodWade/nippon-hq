import type { ImportItem, SectionProgress, TripFolderDocument } from "@/lib/contract";
import { isCalendarDate } from "@/lib/dates";
import { bookingItem } from "@/lib/import-booking";
import { applyStayYear, applyStayYears } from "@/lib/import-hotels";
import type { ReviewEntry } from "@/lib/import-review";
import { EXCEL, officeMime } from "@/lib/office";

// A resumed section can be inserted before previously reviewed sections.
// Never copy a local edit to a different section's row at the same flat index.
export function documentEntries(doc: TripFolderDocument): ReviewEntry[] {
  const positions = new Map<string, number>();
  return (doc.extractedItems ?? []).map(item => {
    // Removing duplicates can also shift rows inside a completed section.
    // Only use original plan fields, never mutable edits or private notes.
    const identity = JSON.stringify([doc.id, item.sectionKey, item.title, item.kind, item.category,
      item.city, item.checkIn, item.checkOut, item.stayRange, item.startTime, item.departAt, item.arriveAt,
      item.kind === "flight" ? item.travelers : null]);
    const position = positions.get(identity) ?? 0;
    positions.set(identity, position + 1);
    return {
      key: identity + ":" + position,
      docId: doc.id,
      item: { ...item, sourceDocumentId: doc.id },
    };
  });
}

export function sectionSummary(progress?: SectionProgress) {
  if (!progress?.total) return "";
  const { total, completed, pending, failed } = progress;
  return [completed + " of " + total + " sections read", failed && failed + " failed", pending && pending + " left"]
    .filter(Boolean).join(" · ");
}

export function unfinished(progress?: SectionProgress) {
  return !!progress && (progress.failed > 0 || progress.pending > 0);
}

export function validStayDates(item: ImportItem) {
  return !!(item.checkIn && item.checkOut && isCalendarDate(item.checkIn) &&
    isCalendarDate(item.checkOut) && item.checkIn < item.checkOut);
}

// Older activity previews sometimes contain just a month/day range in notes.
// Recover only a single clear pair. URLs, multiple ranges and unrelated clocks
// are never a basis for choosing dates or a year.
export function rangeInNotes(notes: string) {
  const text = notes.normalize("NFKC").replace(/(?:https?:\/\/|www\.)\S+/gi, " ");
  const pairs = [...text.matchAll(/(?<![\d/])(\d{1,2}\/\d{1,2})\s*[-–—〜~]\s*(\d{1,2}\/\d{1,2})(?![\d/])/g)];
  if (pairs.length !== 1) return;
  const [, start, end] = pairs[0]!;
  const valid = (day: string) => isCalendarDate("2000-" + day.split("/").map(v => v.padStart(2, "0")).join("-"));
  if (start === end || !valid(start!) || !valid(end!)) return;
  return start + "-" + end;
}

export function legacyHotel(item: ImportItem, doc?: TripFolderDocument) {
  return !!doc && officeMime(doc.name, doc.mime) === EXCEL &&
    item.kind === "idea" && item.category === "sites" && !item.optionalPlan &&
    /(?:hotel|lodging|accommodation|旅館|ホテル)/i.test(doc.name + " " + item.title) &&
    !!rangeInNotes(item.notes);
}

export function changeKind(item: ImportItem, kind: ImportItem["kind"]): ImportItem {
  const toHotel = item.kind === "idea" && kind === "hotel";
  const range = toHotel ? item.stayRange || rangeInNotes(item.notes) : undefined;
  // An activity shows only its start date. Trust a hidden checkout only
  // when the corresponding original range confirms both dates.
  const resolved = range && validStayDates(item)
    ? applyStayYear({ ...item, kind: "hotel", stayRange: range, checkOut: null }, Number(item.checkIn!.slice(0, 4)))
    : undefined;
  const confirmed = !!resolved?.checkOut && resolved.checkIn === item.checkIn && resolved.checkOut === item.checkOut;
  const needsYear = !!range && !confirmed;
  const notes = toHotel ? item.notes.replace(/^Check original: is this a visit or a stay\? Edit the type if needed\.\s*/, "") : item.notes;
  return {
    ...item, kind, participantIds: undefined, reservation: undefined, targetId: undefined,
    travelers: null, confirmation: null, url: toHotel ? item.url : null,
    notes: bookingItem(item) && kind === "idea" ? "" : notes,
    category: kind === "idea" ? "events" : null,
    proposedStay: kind === "hotel" ? true : undefined,
    stayRange: needsYear ? range : undefined, yearRequired: needsYear || undefined, yearHint: undefined,
    checkIn: toHotel && !needsYear ? item.checkIn : null, checkOut: confirmed ? item.checkOut : null,
    checkInTime: null, checkOutTime: null, startTime: null,
    departAt: null, arriveAt: null, airline: null, flightNumber: null, trainName: null,
    trainNumber: null, fromPlace: null, toPlace: null, seat: null, car: null,
  };
}

// Only the server knows which files share a batch, owner and trip.
export function yearSuggestion(entries: ReviewEntry[]) {
  const hints = new Set(entries.map(e => e.item.yearHint));
  return hints.size === 1 ? [...hints][0] : undefined;
}

// A file may cross New Year. Preserve source order within each file, and
// never carry a rollover into another file or overwrite manually edited dates.
export function applyReviewYear(entries: ReviewEntry[], year: number) {
  const updates: Record<string, ImportItem> = {};
  const next = applyStayYears(entries.map(({ item, docId }) => ({
    ...item, yearRequired: true, checkIn: null, checkOut: null, sourceDocumentId: docId,
  })), year);
  next.forEach((item, index) => {
    if (validStayDates(item) && !item.yearRequired) updates[entries[index]!.key] = { ...item, targetId: undefined };
  });
  return updates;
}
