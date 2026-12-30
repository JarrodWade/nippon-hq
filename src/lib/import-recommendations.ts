import type { ImportItem, Member, Trip } from "./contract";
import { daysBetween } from "./dates";
import { ticketOwners, reviewParticipants } from "./import-booking";
import { bookingDates } from "./import-itinerary";

export function defaultTravelers(item: ImportItem, members: Member[], uploader?: string) {
  if (item.kind !== "flight") return reviewParticipants(item, members);
  // Only explicit edits in the current review may override this default.
  const ids = members.filter(m => m.id === uploader).map(m => m.id);
  const riders = item.reservation?.riders.filter(r => ids.includes(r.memberId));
  return { ...item, participantIds: ids, reservation: riders?.length ? { riders } : undefined };
}

export function differentPassenger(item: ImportItem, members: Member[]) {
  if (item.kind !== "flight") return false;
  if (item.notes.startsWith("Check original: confirm passengers")) return true;
  if (!item.travelers?.trim() || /^(?:unknown|tbd)$/i.test(item.travelers.trim())) return false;
  const roster = item.participantIds === null ? members.map(m => m.id) : item.participantIds ?? [];
  const named = ticketOwners(item.travelers, members);
  return !named.length || named.length !== roster.length || named.some(id => !roster.includes(id));
}

export function scheduleOnly(item: ImportItem) {
  return { ...item, scheduleOnly: true, reservation: undefined, seat: null, car: null, confirmation: null, notes: "", url: null,
    travelers: null, attachmentDocumentId: null };
}

// Allow a nearby departure/return, including a connection across New Year.
// When dates are open, a clear majority of nearby bookings can identify
// outliers. Don't guess which of two equally plausible trips is the right one.
export function outOfTrip(items: ImportItem[], trip?: Pick<Trip, "startDate" | "endDate" | "month">): boolean[] {
  const dates = items.map(bookingDates);
  if (trip?.startDate && trip.endDate) {
    const { startDate, endDate } = trip;
    return dates.map(row => row.some(day => daysBetween(day, startDate) > 3 || daysBetween(endDate, day) > 3));
  }
  const month = trip?.month;
  // A month-only trip may cross into the previous or following month.
  const outside = dates.map(row => !!month && row.some(day => {
    const delta = Math.abs(Number(day.slice(5, 7)) - month);
    return delta > 1 && delta < 11;
  }));
  const known = dates.filter((_, i) => !outside[i]).flat().sort();
  const groups: string[][] = [];
  for (const day of known) {
    const last = groups.at(-1);
    if (!last || daysBetween(last.at(-1)!, day) > 30) groups.push([day]);
    else last.push(day);
  }
  if (groups.length < 2) return outside;
  const largest = groups.sort((a, b) => b.length - a.length)[0]!;
  const accepted = new Set(largest.length > known.length / 2 ? largest : []);
  return dates.map(row => row.some(day => !accepted.has(day)));
}
