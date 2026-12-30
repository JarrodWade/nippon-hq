import type { City, ImportItem, Trip } from "./contract";
import { addDays, daysBetween } from "./dates";
import { bookingDates, planImportStops, rangeCrossesAnotherCity, type PlannedImportStop } from "./import-legs";

export { bookingDates, planImportStops, rangeCrossesAnotherCity, type PlannedImportStop };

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
  // Airport connections alone do not imply a stay. Only offer city changes
  // supported by selected accommodation or activity evidence.
  for (const stop of plan.stops.values()) {
    if (!stop.indexes.length) {
      plan.stops.delete(stop.key);
      continue;
    }
    stop.dates = stop.indexes.flatMap(index => items[index]?.kind === "hotel" ? bookingDates(items[index]) : []).sort();
  }
  return plan;
}

export const WAITING_DOCUMENT_MAX = 20;
export const IMPORT_FILE_MAX = 8;
export const IMPORT_ITEM_MAX = 180;
export const IMPORT_SINGLE_RESPONSE_MAX = 40;
