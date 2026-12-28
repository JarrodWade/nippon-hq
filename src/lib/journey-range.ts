import type { Bootstrap, Trip } from "./contract";
import { personalSchedule } from "./journey";
import type { Viewer } from "./flight-people";
import { daysBetween, isCalendarDate } from "./dates";
import { overnightArriveDate } from "./train-display";

export function journeyRange(
  trip: Pick<Trip, "startDate" | "endDate">,
  events: (string | null | undefined)[],
  cityDates: (string | null | undefined)[],
) {
  // City windows are a fallback for old itineraries without trip dates.
  const dates = [trip.startDate, trip.endDate, ...events, ...(!trip.startDate ? cityDates : [])]
    .filter((v): v is string => !!v && isCalendarDate(v)).sort();
  const startDate = dates[0] ?? null;
  const endDate = dates.at(-1) ?? null;
  return { startDate, endDate, dayCount: startDate && endDate ? daysBetween(startDate, endDate) + 1 : 0 };
}

export function displayTrip(data: Pick<Bootstrap, "trip" | "cities" | "ideas" | "stays" | "flights" | "trains">, viewer?: Viewer) {
  const schedule = personalSchedule(data, viewer);
  const events = [
    ...schedule.ideas.map(i => i.scheduledDate),
    ...schedule.stays.flatMap(s => [s.checkIn, s.checkOut]),
    ...schedule.flights.flatMap(f => [f.departAt?.trim().slice(0,10), f.arriveAt?.trim().slice(0,10)]),
    ...schedule.trains.flatMap(t => [t.date, t.arriveDate ?? overnightArriveDate(t.date, t.departTime, t.arriveTime)]),
  ];
  return { ...data.trip, ...journeyRange(data.trip, events, data.cities.flatMap(c => [c.startDate, c.endDate])) };
}
