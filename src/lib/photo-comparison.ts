import type { Bootstrap, Expense, PhotoBooking, PhotoReview } from "./contract";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { participates } from "./flight-people";
import { activityDate, suggestTicketActivity } from "./ticket-activity";
import { parseAmount, type Purchase } from "./wallet";

const key = (s?: string | null) => s?.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || "";
const airport = (s: string) => parseFlightPlace(s).code || s;
export type Candidate = { id: string; details: PhotoBooking; exact: boolean };

// Never compare against a different traveler's personal itinerary. Return
// candidates, not a write target. Even a unique near-match needs review.
export function compareBooking(b: PhotoBooking, data: Bootstrap): Candidate[] {
  const rows: Candidate[] = [];
  const transport = b.kind === "flight" || b.kind === "train";
  function consider(id: string, saved: PhotoBooking, area = "") {
    const date = !!b.date && b.date === saved.date;
    const start = !!b.time && b.time === saved.time;
    const end = (!b.endDate || b.endDate === saved.endDate) && (!b.endTime || b.endTime === saved.endTime);
    let exact = false;
    if (transport) {
      const route = !!b.origin && !!b.destination && key(b.origin) === key(saved.origin) && key(b.destination) === key(saved.destination);
      const service = !!b.number && key(b.number) === key(saved.number);
      if (!route && !(service && (date || !b.date))) return;
      exact = route && date && start && end && (!b.number || service) &&
        (service || !saved.name || key(b.name) === key(saved.name));
    } else {
      const venue = key(saved.name);
      const printed = key(b.name);
      const same = !!venue && (venue === printed ||
        (printed.startsWith(venue) && printed.length > venue.length && key(area).includes(printed.slice(venue.length))));
      if (!same && !suggestTicketActivity([{ name: b.name, date: null }], [{ id, title: saved.name }]) &&
          !suggestTicketActivity([{ name: saved.name, date: null }], [{ id, title: b.name }])) return;
      exact = same && date && (b.kind === "stay"
        ? !!b.endDate && !!b.date && b.endDate > b.date && end && (!b.time || start)
        : start);
    }
    rows.push({ id, details: saved, exact });
  }

  const blank = { origin: null, destination: null, number: null, endDate: null, endTime: null };
  if (b.kind === "flight") {
    for (const f of data.flights) {
      if (!participates(f, data)) continue;
      const start = parseFlightWhen(f.departAt), end = parseFlightWhen(f.arriveAt);
      consider(f.id, { kind: b.kind, name: f.airline, number: f.flightNumber, origin: airport(f.fromPlace),
        destination: airport(f.toPlace), date: start.date, time: start.time, endDate: end.date, endTime: end.time });
    }
  } else if (b.kind === "train") {
    for (const t of data.trains) {
      if (!participates(t, data)) continue;
      consider(t.id, { kind: b.kind, name: t.trainName, number: t.trainNumber, origin: t.origin,
        destination: t.destination, date: t.date, time: t.departTime, endDate: t.arriveDate, endTime: t.arriveTime });
    }
  } else if (b.kind === "stay") {
    for (const s of data.stays) {
      if (!participates(s, data) || s.proposedStay) continue;
      consider(s.id, { ...blank, kind: b.kind, name: s.name, date: s.checkIn, time: s.checkInTime,
        endDate: s.checkOut, endTime: s.checkOutTime }, data.cities.find(c => c.id === s.cityId)?.name);
    }
  } else {
    for (const i of data.ideas) {
      if (i.isSample || i.category === "travel") continue;
      consider(i.id, { ...blank, kind: i.category, name: i.title, date: activityDate(i, data.cities), time: i.startTime }, i.area);
    }
  }
  return rows.sort((a, c) => Number(c.exact) - Number(a.exact) ||
    Number(c.details.date === b.date) - Number(a.details.date === b.date));
}

export type ReceiptReview = Extract<PhotoReview, { kind: "receipt" }>;
export function receiptMatches(b: ReceiptReview, receipts: Purchase[], expenses: Expense[]) {
  const amount = b.currency && b.total ? parseAmount(b.total, b.currency) : null;
  const matches = (name: string, date: string, currency: string, price: number | null) =>
    !!key(b.shop) && key(b.shop) === key(name) && !!b.date && date === b.date &&
    (amount == null || price == null || (b.currency === currency && price === amount));
  return {
    private: receipts.some(r => matches(r.shop, r.purchased, r.currency, r.amount)),
    shared: expenses.some(({ status, payload: p }) => status !== "discarded" &&
      [p.merchant.name, p.merchant.originalName].some(name => p.schema === "nippon-hq.expense.v2"
        ? matches(name, p.date, "USD", p.totalCents) : matches(name, p.date, "JPY", p.totalJpy))),
  };
}
