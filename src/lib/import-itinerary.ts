import type { City, ImportItem, Trip } from "./contract";
import { findCity } from "./city-match";
import { addDays, daysBetween, isCalendarDate } from "./dates";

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
  if (startDate === current?.startDate && endDate === current.endDate) return null;
  return { startDate, endDate };
}

export function activityDay(city: City | undefined, item: ImportItem) {
  const date = bookingDates(item)[0];
  if (!date || !city?.startDate) return null;
  const day = daysBetween(city.startDate, date) + 1;
  return day > 0 && day <= city.dayCount ? day : null;
}

export function importStops(items: ImportItem[], picked: boolean[], cities: City[], choices: Record<number, string>) {
  const stops = new Map<string, { city?: City; name: string; dates: string[]; indexes: number[] }>();
  const missing: number[] = [];
  items.forEach((item, index) => {
    if (!picked[index] || (item.kind !== "hotel" && item.kind !== "idea")) return;
    const name = (choices[index] ?? item.city ?? "").trim();
    if (!name) {
      if (item.kind === "hotel") missing.push(index);
      return;
    }
    const city = findCity(cities, name, { start: item.checkIn, end: item.checkOut }) ?? undefined;
    const key = city?.id ?? "new:" + name.toLowerCase();
    const stop = stops.get(key) ?? { city, name, dates: [], indexes: [] };
    stop.dates.push(...bookingDates(item));
    stop.indexes.push(index);
    stops.set(key, stop);
  });
  return { stops, missing };
}

export const IMPORT_FILE_MAX = 8;
