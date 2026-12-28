import { traveling, type Viewer } from "./flight-people";
import { airportTimeZone } from "./airports";
import type { City } from "./contract";
import { calendarDateInZone, resolveTimeZone } from "./dates";
import { parseFlightPlace, parseFlightWhen, zonedLocalToUtcMs } from "./flight-display";
import { knownEndpoint, type JourneyDay, type JourneyItem } from "./journey";
import { cityHint, ideaLocation } from "./journey-places";
import { cityMatchesStation, isClockTime, overnightArriveDate } from "./train-display";

type Hotel = Extract<JourneyItem, { kind: "hotel" }>;
type Stop = { instant: number; date: string; item: JourneyItem; time: string; arrival: boolean };
type Summary = { today: string; next: Stop | null; tonight: Hotel | null };

export function tonightAt(day: JourneyDay) {
  const stays = new Map<string, Hotel>();
  for (const item of day.items) {
    if (item.kind !== "hotel") continue;
    const { id, checkIn, checkOut } = item.stay;
    if (checkIn && checkOut && checkIn <= day.date && day.date < checkOut) stays.set(id, item);
  }
  return stays.size === 1 ? [...stays.values()][0] : null;
}

export function journeyToday(days: JourneyDay[], cities: City[], now: Date, localZone: string, viewer?: Viewer): Summary | null {
  const device = resolveTimeZone(localZone);
  const today = calendarDateInZone(device, now);
  const current = days.find(day => day.date === today);
  if (!current) return null;

  const zoneFor = (name: string) => cities.find(c => c.name === name)?.timeZone;
  const nowMs = now.getTime();
  let earliest = Infinity;
  let next: Stop | null = null;
  // Journey days are sorted. Allow for local events on either side of the date line.
  const maxOffset = 14 * 3_600_000;
  for (const { date, items } of days) {
    const midnight = Date.parse(date);
    if (midnight + 86_400_000 + maxOffset <= nowMs) continue;
    if (midnight - maxOffset >= earliest) break;

    for (const item of items) {
      function consider(time: string | null, zone?: string, arrival = false) {
        if (!time || !isClockTime(time)) return false;
        let instant;
        try {
          instant = zonedLocalToUtcMs(date, time, zone || device);
        } catch {
          // An invalid saved zone should not break the trip view.
          instant = zonedLocalToUtcMs(date, time, device);
        }
        if (instant === null || instant <= nowMs) return false;
        if (instant < earliest) {
          earliest = instant;
          next = { instant, date, item, time, arrival };
        }
        return true; // A pending departure always takes precedence over its own arrival.
      }

      // A same-day card has two clocks. A separate overnight arrival has just one.
      // Never interpret a display fallback (arrival in the departure slot) as a departure.
      if (item.kind === "flight") {
        const { flight } = item;
        if (!traveling(flight.travelers, viewer)) continue;
        const airport = (place: string, when: string | null, arrival: boolean) => {
          const clock = parseFlightWhen(when);
          if (clock.date !== date || !clock.time || !knownEndpoint(place)) return;
          const { code, city } = parseFlightPlace(place);
          const zone = airportTimeZone(code) || zoneFor(cityHint(city, cities));
          return consider(clock.time, zone, arrival);
        };
        if (!item.arrival && airport(flight.fromPlace, flight.departAt, false)) continue;
        airport(flight.toPlace, flight.arriveAt, true);
      } else if (item.kind === "train") {
        if (!traveling(item.train.travelers, viewer)) continue;
        const { origin, destination, date: ride, departTime, arriveDate, arriveTime } = item.train;
        const zone = (place: string) => cities.find(c => cityMatchesStation(c, place))?.timeZone;
        if (!item.arrival && ride === date && knownEndpoint(origin) && consider(departTime, zone(origin))) continue;
        if ((arriveDate ?? overnightArriveDate(ride, departTime, arriveTime)) === date && knownEndpoint(destination)) {
          consider(arriveTime, zone(destination), true);
        }
      } else if (item.time) {
        const id = item.kind === "idea" ? item.idea.cityId : item.stay.cityId;
        const zone = cities.find(c => c.id === id)?.timeZone ||
          zoneFor(item.kind === "idea" ? ideaLocation(item.idea, cities).label : item.city);
        consider(item.time, zone);
      }
    }
  }
  return { today, next, tonight: tonightAt(current) };
}

export function planName(item: JourneyItem, arrival: boolean) {
  if (item.kind === "idea") return item.label;
  if (item.kind === "hotel") return (item.phase === "out" ? "Checkout · " : item.phase === "in" ? "Check-in · " : "") + item.label;
  const place = item.kind === "flight"
    ? arrival ? item.flight.toPlace : item.flight.fromPlace
    : arrival ? item.train.destination : item.train.origin;
  return (arrival ? "Arrive " : "Depart ") + place + " · " + item.label;
}

// Keep document links, notes, reservation details and unrelated stops off the list page.
export function tripPreview(summary: Summary | null) {
  if (!summary) return null;
  const { today, next, tonight } = summary;
  const sameStay = next?.item.kind === "hotel" && next.item.phase === "in" &&
    next.item.stay.id === tonight?.stay.id;
  return {
    today,
    next: next && {
      name: planName(next.item, next.arrival),
      date: next.date,
      time: next.time,
      instant: next.instant,
    },
    tonight: sameStay ? null : tonight?.label ?? null,
  };
}

export type TripPreview = NonNullable<ReturnType<typeof tripPreview>>;
