import type { City, ImportItem, Trip } from "./contract";
import { addDays, daysBetween, isCalendarDate } from "./dates";
import { planImportStops, rangeCrossesAnotherCity, type PlannedImportStop } from "./import-legs";

export { planImportStops, rangeCrossesAnotherCity, type PlannedImportStop };

export function bookingDates(item: ImportItem) {
  return [item.checkIn, item.checkOut, item.departAt?.slice(0, 10), item.arriveAt?.slice(0, 10)]
    .filter((date): date is string => !!date && isCalendarDate(date)).sort();
}

type Window = Pick<Trip, "startDate" | "endDate">;

export function expandedDates(current: Window | undefined, dates: string[], minimumDays = 1) {
  if (!dates.length) return null;
  const all = [...dates, current?.startDate, current?.endDate].filter((d): d is string => !!d).sort();
  const startDate = all[0]!;
  const last = all[all.length - 1]!;
  const minimumEnd = addDays(startDate, Math.max(0, minimumDays - 1));
  const endDate = last < minimumEnd ? minimumEnd : last;
  if (startDate === current?.startDate && endDate === current?.endDate) return null;
  return { startDate, endDate };
}

export function activityDay(city: City | undefined, item: ImportItem) {
  const date = bookingDates(item)[0];
  if (!date || !city?.startDate) return null;
  const day = daysBetween(city.startDate, date) + 1;
  return day > 0 && day <= city.dayCount ? day : null;
}

export function importStops(items: ImportItem[], picked: boolean[], cities: City[], choices: Record<number, string>) {
  const plan = planImportStops(items, picked, cities, choices);
  // A day trip need not extend a city's dates. Keep the planner's flight and return-visit proposals.
  for (const stop of plan.stops.values()) {
    if (stop.city) {
      stop.dates = stop.indexes.flatMap(index => items[index]?.kind === "hotel" ? bookingDates(items[index]) : []).sort();
    }
  }
  return plan;
}

export const IMPORT_FILE_MAX = 8;
