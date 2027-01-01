import { dayHotels } from "./activity-day";
import { addDays, isCalendarDate } from "./dates";
import { parseFlightWhen } from "./flight-display";
import type { JourneyDay } from "./journey";

export type CityDay = { from: string; night: string; flight: boolean };
type Segment = { start: number; end: number; city: string; flight: boolean; previous: string };

// The day picker can suggest a city from planned dates. The line only describes
// the traveler's actual stays, so a day trip or a gap never moves their base.
export function cityDay(day: JourneyDay): CityDay {
  const morning = new Set<string>(), tonight = new Set<string>();
  for (const { stay, city } of dayHotels(day)) {
    const { checkIn, checkOut } = stay;
    if (!checkIn || !checkOut || checkOut <= checkIn) continue;
    if (checkIn < day.date && day.date <= checkOut) morning.add(city.trim());
    if (checkIn <= day.date && day.date < checkOut) tonight.add(city.trim());
  }
  const from = tonight.size <= 1 && morning.size === 1 ? [...morning][0] : "";
  const night = tonight.size === 1 ? [...tonight][0] : "";
  const flight = !tonight.size && day.items.some(item => {
    if (item.kind !== "flight" || item.arrival) return false;
    const arrival = parseFlightWhen(item.flight.arriveAt).date;
    return isCalendarDate(arrival) && arrival > day.date;
  });
  return { from, night, flight };
}

export function cityCaption({ from, night, flight }: CityDay) {
  const next = flight ? "In flight" : night;
  return from && next && from !== next ? from + " → " + next : next || (from && from + " · Check-out");
}

// Positions are in date cells. An interchange is exactly halfway across
// the transfer date, regardless of the local check-in or flight time.
export function cityLine(days: JourneyDay[]) {
  const stops = days.map(cityDay);
  const segments: Segment[] = [];
  function extend(start: number, end: number, city: string, flight = false, previous = "") {
    if (!city && !flight) return;
    const last = segments.at(-1);
    if (last && last.end === start && last.city === city && last.flight === flight &&
        Number.isInteger(start) && addDays(days[start - 1].date, 1) === days[start].date) {
      last.end = end;
    } else {
      segments.push({ start, end, city, flight, previous });
    }
  }
  stops.forEach(({ from, night, flight }, i) => {
    if (from && from !== night) {
      extend(i, i + 0.5, from);
      extend(i + 0.5, i + 1, night, flight, from);
    } else {
      extend(i, i + 1, night, flight);
    }
  });
  return { stops, segments };
}
