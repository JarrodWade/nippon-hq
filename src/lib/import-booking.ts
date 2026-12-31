import type { City, Flight, Idea, ImportItem, Member, Reservation, ReservationInput, Rider, Stay, Train } from "./contract";
import { isCalendarDate } from "./dates";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { isClockTime } from "./train-display";

export function bookingItem(item: ImportItem) {
  return item.kind !== "idea" || item.category === "travel";
}

function key(s?: string | null) {
  return s?.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ?? "";
}

// Match every named passenger or ask. Never match a surname in an airline
// LAST/FIRST pair, a substring, the email sender, or just one of several names.
export function passengerIds(raw: string | null, members: Member[]): string[] {
  if (!raw?.trim() || /^(?:everyone|unknown|all|tbd)$/i.test(raw.trim())) return [];
  const ids = new Set<string>();
  for (const passenger of raw.split(/[,;&\n]|\s+and\s+/i)) {
    const parts = passenger.split("/").map(key);
    if (parts.length > 2 || parts.some(p => !p)) return [];
    if (parts.length === 2 && members.some(m => key(m.name) === parts[0])) return [];
    const name = parts.at(-1)!.replace(/^(?:mrs?|ms|dr|miss)\.?\s+/, "").replace(/\s+(?:mrs?|ms|dr|miss)\.?$/, "");
    const given = parts.length === 2 && !members.some(m => key(m.name) === name)
      ? name.replace(/(?:mrs?|ms|miss)$/, "") : name;
    const full = parts.length === 2 ? given + " " + parts[0] : name;
    const exact = members.filter(m => key(m.name) === full);
    const hits = exact.length && full.includes(" ") ? exact :
      members.filter(m => key(m.name).split(" ")[0] === given && (parts.length === 1 || !key(m.name).includes(" ")));
    if (hits.length !== 1 || ids.has(hits[0]!.id)) return [];
    ids.add(hits[0]!.id);
  }
  return [...ids];
}

export function reviewParticipants(item: ImportItem, members: Member[]) {
  if (!bookingItem(item) || item.participantIds !== undefined) return item;
  return { ...item, participantIds: item.kind === "flight" ? passengerIds(item.travelers, members) : null };
}

// A confirmed roster may use just a first name while the ticket includes
// a surname. Never use this fallback to choose who joins the flight.
export function ticketOwners(raw: string | null, members: Member[]) {
  const exact = passengerIds(raw, members);
  if (exact.length || !raw || /[,;&/\n]|\band\b/i.test(raw)) return exact;
  const parts = key(raw).replace(/^(?:mrs?|ms|dr|miss)\.? /, "").split(" ");
  if (parts.length < 2 || !parts.every(part => /^[\p{L}'’-]+$/u.test(part))) return [];
  const possible = members.filter(m => key(m.name).split(" ")[0] === parts[0]);
  if (possible.length !== 1 || key(possible[0]!.name) !== parts[0] ||
      members.some(m => parts.slice(1).includes(key(m.name).split(" ")[0]!))) return [];
  return [possible[0]!.id];
}

export function bookingRiders(item: ImportItem, members: Member[]): Rider[] {
  const ids = item.participantIds === null ? members.map(m => m.id) : item.participantIds ?? [];
  const named = item.kind === "flight" ? ticketOwners(item.travelers, members) : passengerIds(item.travelers, members);
  return ids.map(memberId => {
    const rider = item.reservation?.riders.find(r => r.memberId === memberId);
    if (rider) return rider;
    if (ids.length === 1 && (!item.travelers || (named.length === 1 && named[0] === memberId)) &&
        (item.kind === "flight" || item.kind === "train")) {
      return { memberId, seat: item.seat ?? "", car: item.car ?? "" };
    }
    return { memberId };
  });
}

export type Service = {
  kind: ImportItem["kind"];
  day?: string | null;
  time?: string | null;
  end?: string | null;
  arrival?: string | null;
  from?: string | null;
  to?: string | null;
  number?: string | null;
  name?: string | null;
  city?: string | null;
};

export function proposalService(i: ImportItem): Service {
  const depart = parseFlightWhen(i.departAt), arrive = parseFlightWhen(i.arriveAt);
  if (i.kind === "hotel") return {
    kind: i.kind, name: i.title, city: i.city, day: i.checkIn, end: i.checkOut,
    time: i.checkInTime, arrival: i.checkOutTime,
  };
  if (i.kind === "idea") return { kind: i.kind, name: i.title, city: i.city, day: i.checkIn, time: i.startTime, from: i.area };
  return {
    kind: i.kind, from: i.fromPlace, to: i.toPlace,
    day: depart.date || (i.kind === "train" ? i.checkIn : null), time: depart.time,
    end: arrive.date, arrival: arrive.time, number: i.kind === "flight" ? i.flightNumber : i.trainNumber,
    name: i.kind === "flight" ? i.airline : i.trainName,
  };
}

export type BookingRow = Flight | Train | Stay | Idea;

export function savedService(row: BookingRow, cities: City[]): Service {
  if ("flightNumber" in row) {
    const depart = parseFlightWhen(row.departAt), arrive = parseFlightWhen(row.arriveAt);
    return { kind: "flight", from: row.fromPlace, to: row.toPlace, day: depart.date, time: depart.time,
      end: arrive.date, arrival: arrive.time, number: row.flightNumber, name: row.airline };
  }
  if ("trainNumber" in row) return { kind: "train", from: row.origin, to: row.destination,
    day: row.date, time: row.departTime, end: row.arriveDate, arrival: row.arriveTime, name: row.trainName, number: row.trainNumber };
  const city = cities.find(c => c.id === row.cityId)?.name;
  if ("checkIn" in row) {
    let location = city;
    // A city outside the approved city list is retained in the generated map query.
    if (!location && row.mapUrl) {
      try {
        const query = new URL(row.mapUrl).searchParams.get("query");
        if (query?.startsWith(row.name + " ")) location = query.slice(row.name.length + 1);
      } catch { /* no trustworthy location */ }
    }
    return { kind: "hotel", name: row.name, city: location, day: row.checkIn, end: row.checkOut,
      time: row.checkInTime, arrival: row.checkOutTime };
  }
  return { kind: "idea", name: row.title, city: city ?? undefined, day: row.scheduledDate, time: row.startTime, from: row.area };
}

// A stay schedule can recur in a PDF, Word archive and an email. Only
// collapse schedule-only copies. Two actual reservations may share a stay.
export function repeatedStayPlan(a: ImportItem, b: ImportItem) {
  const scheduleOnly = (i: ImportItem) => i.proposedStay && !i.confirmation && !i.reservation?.confirmation;
  if (a.kind !== "hotel" || b.kind !== "hotel" ||
      (a.attachmentDocumentId ?? a.sourceDocumentId) === (b.attachmentDocumentId ?? b.sourceDocumentId) ||
      a.targetId === "new" || b.targetId === "new" || (!scheduleOnly(a) && !scheduleOnly(b))) return false;
  return serviceMatch(proposalService(a), proposalService(b)) === "same";
}

function flightCode(service: Service) {
  const number = key(service.number).replace(/[\s-]/g, "");
  if (/^[a-z\d]{2}\d{1,4}[a-z]?$/.test(number) && /[a-z]/.test(number.slice(0, 2))) return number;
  return /^\d{1,4}$/.test(number) && /^[a-z\d]{2}$/.test(key(service.name)) ? key(service.name) + number : "";
}

function endpoint(place: string | undefined | null, flight: boolean) {
  if (!place || /^(?:tbd|unknown|n\/?a|\?)$/i.test(place.trim())) return "";
  return flight ? parseFlightPlace(place).code || key(place) : key(place).replace(/(?: station|駅)$/, "");
}

// A PNR, seat or passenger list identifies a ticket, never a service.
// Partial evidence may be offered for human confirmation but never auto-linked.
export function serviceMatch(a: Service, b: Service): "same" | "check" | null {
  if (a.kind !== b.kind || !a.day || !isCalendarDate(a.day) || a.day !== b.day) return null;
  if ([a.time, b.time, a.arrival, b.arrival].some(v => v && !isClockTime(v))) return null;
  if ((a.time && b.time && a.time !== b.time) || (a.end && b.end && a.end !== b.end) ||
      (a.arrival && b.arrival && a.arrival !== b.arrival)) return null;
  if (a.kind === "hotel" || a.kind === "idea") {
    if (!key(a.name) || key(a.name) !== key(b.name) || (a.city && b.city && key(a.city) !== key(b.city))) return null;
    if (a.kind === "idea") return key(a.from) === key(b.from) && !!a.time && a.time === b.time &&
      key(a.city) === key(b.city) ? "same" : null;
    if (!a.end || a.end !== b.end || !isCalendarDate(a.end) || a.end <= a.day) return null;
    return key(a.city) === key(b.city) ? "same" : "check";
  }
  const flight = a.kind === "flight";
  const from = endpoint(a.from, flight), to = endpoint(a.to, flight);
  if (!from || !to || from === to || from !== endpoint(b.from, flight) || to !== endpoint(b.to, flight)) return null;
  if (flight) {
    const x = flightCode(a), y = flightCode(b);
    if (x && y) {
      if (x !== y) return null;
      if (a.name && b.name && key(a.name) !== key(b.name) && key(a.name) !== x.slice(0, 2) && key(b.name) !== y.slice(0, 2)) return "check";
      return "same";
    }
    if (a.number && b.number && key(a.number) !== key(b.number)) return null;
    if (a.name && b.name && key(a.name) !== key(b.name)) return null;
  } else {
    if (a.number && b.number && key(a.number) !== key(b.number)) return null;
    if (a.name && b.name && key(a.name) !== key(b.name)) return null;
    if (a.name && b.name && a.number && b.number) return "same";
    if (a.name && b.name && a.time && a.time === b.time) return "same";
  }
  return "check";
}

function ticketKey(input: ReservationInput) {
  const riders = input.riders.map(r => [r.memberId, r.seat ?? "", r.car ?? "", r.room ?? ""]).sort();
  return JSON.stringify([riders, input.confirmation ?? "", input.confirmationUrl || null, input.notes ?? "",
    input.documents ?? [], [...(input.grantIds ?? [])].sort(), [...(input.holderIds ?? [])].sort()]);
}

export function repeatedTicket(known: Reservation[] | undefined, incoming: ReservationInput, booker: string) {
  return known?.find(r => r.bookerId === booker && r.canManage && r.canView && ticketKey(r) === ticketKey(incoming));
}
