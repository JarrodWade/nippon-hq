import type { Bootstrap, Trip } from "./contract";
import { traveling, type Viewer } from "./flight-people";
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
  const events = [
    ...data.ideas.map(i => i.scheduledDate),
    ...data.stays.flatMap(s => [s.checkIn, s.checkOut]),
    ...data.flights.filter(f => traveling(f.travelers, viewer)).flatMap(f => [f.departAt?.trim().slice(0,10), f.arriveAt?.trim().slice(0,10)]),
    ...data.trains.flatMap(t => [t.date, t.arriveDate ?? overnightArriveDate(t.date, t.departTime, t.arriveTime)]),
  ];
  return { ...data.trip, ...journeyRange(data.trip, events, data.cities.flatMap(c => [c.startDate, c.endDate])) };
}
