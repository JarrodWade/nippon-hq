import { airportTimeZone } from "./airports";
import type { Bootstrap } from "./contract";
import { addDays, isCalendarDate } from "./dates";
import { formatDayClock } from "./day-items";
import { formatDurationMinutes } from "./duration";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { assignedNames } from "./flight-people";
import { stationFor } from "./japan-transit";
import { connection, flexible, knownEndpoint, type JourneyDay, type JourneyItem } from "./journey";
import { ideaLocation, travelRoute } from "./journey-places";
import { journeyInstant, transferSignature, transferWindow } from "./journey-transit";
import { isClockTime, overnightArriveDate } from "./train-display";

type Context = Partial<Pick<Bootstrap, "trip">> & Pick<Bootstrap, "cities" | "me" | "members" | "stays" | "transit">;
type Ride = Extract<JourneyItem, { kind: "flight" | "train" }>;
type Timed = { date: string; item: Ride | Extract<JourneyItem, { kind: "idea" }>; start: number; end: number };
export type JourneyCheck = {
  kind: "overlap" | "duplicate" | "transfer" | "night";
  title: string;
  detail: string;
  items: Timed["item"][];
  until: number;
  id: string;
};

// Dismissals are cosmetic and device-local. Persist no labels, booking
// references, dates or raw transfer keys (they can include Maps addresses).
export function checkId(parts: unknown[]) {
  let hash = 2166136261;
  for (const char of JSON.stringify(parts)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

function mine(item: Ride, { me, members }: Context) {
  const who = (item.kind === "flight" ? item.flight : item.train).travelers.trim();
  return !who || /^everyone$/i.test(who) || !!me && assignedNames(who, members).includes(me.name);
}

function timed(item: JourneyItem, date: string, source: Context): Timed | null {
  if (item.kind === "hotel") return null;
  const cityZone = (name: string) => {
    const zones = new Set(source.cities.filter(c => c.name === name).map(c => c.timeZone));
    return zones.size === 1 ? [...zones][0] : undefined;
  };
  if (item.kind === "idea") {
    if (!item.time || travelRoute(item.idea) || item.idea.needsTypeReview) return null;
    const start = journeyInstant(date, item.time, cityZone(ideaLocation(item.idea, source.cities).label));
    return start == null ? null : { date, item, start, end: start };
  }
  if (!mine(item, source)) return null;
  let start, end;
  if (item.kind === "flight") {
    const { fromPlace, toPlace, departAt, arriveAt } = item.flight;
    const airport = (place: string, raw: string | null) => {
      if (!knownEndpoint(place)) return null;
      const clock = parseFlightWhen(raw);
      return journeyInstant(clock.date, clock.time, airportTimeZone(parseFlightPlace(place).code), raw);
    };
    start = airport(fromPlace, departAt);
    end = airport(toPlace, arriveAt);
  } else {
    const ride = item.train;
    const zone = (name: string) => {
      const city = cityZone(name);
      if (!stationFor(name)) return city;
      return city && city !== "Asia/Tokyo" ? undefined : "Asia/Tokyo";
    };
    start = journeyInstant(ride.date, ride.departTime, zone(ride.origin));
    end = journeyInstant(ride.arriveDate ?? overnightArriveDate(ride.date, ride.departTime, ride.arriveTime),
      ride.arriveTime, zone(ride.destination));
  }
  if (start == null || end == null || end <= start || end - start > 36 * 3600000) return null;
  return { date, item, start, end };
}

function sameRide(a: Ride, b: Ride) {
  if (a.kind === "flight" && b.kind === "flight") {
    return parseFlightPlace(a.flight.fromPlace).code === parseFlightPlace(b.flight.fromPlace).code &&
      parseFlightPlace(a.flight.toPlace).code === parseFlightPlace(b.flight.toPlace).code;
  }
  const station = (s: string) => stationFor(s) || s;
  return a.kind === "train" && b.kind === "train" &&
    station(a.train.origin) === station(b.train.origin) && station(a.train.destination) === station(b.train.destination);
}

function sameTicket(a: Ride, b: Ride) {
  const first = a.kind === "flight" ? a.flight : a.train;
  const second = b.kind === "flight" ? b.flight : b.train;
  if (!first.confirmation?.trim() || first.confirmation !== second.confirmation || first.travelers !== second.travelers) return false;
  if ("seat" in first && "seat" in second) {
    return first.seat === second.seat && first.car === second.car && first.trainNumber === second.trainNumber;
  }
  return "flightNumber" in first && "flightNumber" in second && first.flightNumber === second.flightNumber;
}

export function journeyChecks(days: JourneyDay[], source: Context) {
  const checks = new Map<string, JourneyCheck[]>();
  const add = (date: string, check: Omit<JourneyCheck, "id">, basis: unknown[]) => {
    const list = checks.get(date) ?? [];
    const id = checkId([date, check.kind, check.items.map(i => i.key), ...basis]);
    if (!list.some(c => c.id === id)) list.push({ ...check, id });
    checks.set(date, list);
  };
  const stops: Timed[] = [];
  const estimates = source.transit?.estimates;
  const haveEstimates = estimates && Object.keys(estimates).length > 0;
  const travelNights = new Set<string>();
  const uncertainStay = source.stays.some(s => !s.checkIn || !s.checkOut || !isCalendarDate(s.checkIn) ||
    !isCalendarDate(s.checkOut) || s.checkOut <= s.checkIn);
  for (const { date, items } of days) {
    let anchor: Timed | null = null;
    let required = 0;
    for (const [index, item] of items.entries()) {
      const next = timed(item, date, source);
      if (next && (next.item.kind === "idea" || !next.item.arrival)) stops.push(next);
      if (item.kind === "train" || item.kind === "flight") {
        if (mine(item, source)) {
          if (item.kind === "flight" || !item.enter || !item.exit || !item.time || item.time < "05:00" ||
              !item.train.arriveTime || item.train.arriveTime >= "23:00") travelNights.add(date);
        }
      } else if (item.kind === "idea" && item.idea.category === "travel") travelNights.add(date);

      // Add only saved, still-adjacent estimates. A flexible stop contributes
      // zero dwell time. Even that lower bound must fit between fixed clocks.
      if (!haveEstimates) continue;
      if (anchor) {
        const prev = items[index - 1];
        const link = connection(prev, item, source.trip?.transportMode);
        const plan = transferWindow(prev, item, date, false, source.cities, source.trip?.transportMode);
        const estimate = link && estimates[transferSignature(prev, item, date, false, link, plan)];
        if (!estimate) anchor = null;
        else {
          required += estimate.travel + estimate.buffer;
          if (next && anchor.end <= next.start && required * 60000 > next.start - anchor.end) {
            const gap = (next.start - anchor.end) / 60000;
            add(date, { kind: "transfer", title: "Transfer short by " + formatDurationMinutes(required - gap),
              detail: "Your saved travel and buffers need " + required + " min. There are " + gap + " min between " +
                anchor.item.label + " and " + next.item.label + ", before time at stops.",
              items: [anchor.item, next.item], until: next.start }, [anchor.end, next.start, required]);
          }
        }
      }
      if (!flexible(item)) {
        anchor = next;
        required = 0;
      }
    }
  }

  stops.sort((a, b) => a.start - b.start || b.end - a.end);
  let active: Timed | undefined;
  for (const stop of stops) {
    if (active && stop.start < active.end && active.item.kind !== "idea") {
      const first = active.item, second = stop.item;
      const same = second.kind !== "idea" && stop.start === active.start && stop.end === active.end && sameRide(first, second);
      // Separate seats or codeshare records for the same journey aren't overlaps.
      if (same && !sameTicket(first, second)) continue;
      add(stop.date, {
        kind: same ? "duplicate" : "overlap",
        title: same ? "Possible duplicate ticket" : "Plans overlap · " + formatDurationMinutes((active.end - stop.start) / 60000),
        detail: same ? second.label + " appears twice with the same time and confirmation." :
          second.label + (second.kind === "idea" ? " starts at " : " departs at ") + formatDayClock(second.time) +
          ", " + formatDurationMinutes((active.end - stop.start) / 60000) + " before " + first.label + " arrives.",
        items: [first, second], until: stop.start,
      }, [active.start, active.end, stop.start, stop.end]);
    }
    if (!active || stop.end > active.end) active = stop;
  }

  // A single hole between known stays is actionable. Don't nag about
  // open-ended trips, airport nights or inferred trip start/end dates.
  if (!uncertainStay && source.stays.length >= 2) {
    for (const { date, items } of days) {
      const tomorrow = addDays(date, 1);
      if (travelNights.has(date) || travelNights.has(tomorrow) ||
          !items.some(i => i.kind === "hotel" && i.phase === "out") ||
          source.stays.some(s => s.checkIn! <= date && date < s.checkOut!) ||
          !source.stays.some(s => s.checkIn === tomorrow)) continue;
      const stays = source.stays.filter(s => s.checkOut === date || s.checkIn === tomorrow);
      if (stays.length !== 2) continue;
      const zone = (id: string | null) => source.cities.find(c => c.id === id)?.timeZone;
      const local = zone(stays[0].cityId);
      if (local !== zone(stays[1].cityId)) continue;
      // For a city-free stay the date-only note follows the device calendar, like Today.
      const until = local ? journeyInstant(tomorrow, "00:00", local) : Date.parse(tomorrow + "T00:00:00");
      if (!until) continue;
      add(date, { kind: "night", title: "One night between stays", items: [],
        detail: "No lodging is listed for this night. The next check-in is tomorrow.",
        until }, stays.map(s => s.id));
    }
  }
  return checks;
}
