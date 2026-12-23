import type { City, Stay } from "./contract";
import { addDays, calendarDateInZone } from "./dates";

const NEAR_KM = 80;

export function dayDate(startDate: string | null, dayNumber: number): string | null {
  if (!startDate || dayNumber < 1) return null;
  return addDays(startDate, dayNumber - 1);
}

export function cityForDate(cities: City[], date: string): City | null {
  const covering = cities.filter((city) => city.startDate && city.endDate && city.startDate <= date && date <= city.endDate);
  if (covering.length <= 1) return covering[0] ?? null;
  // Same-day checkout and check-in: the arriving city owns the transfer day.
  return covering.find((city) => city.startDate === date) ?? covering[0] ?? null;
}

export type DayStay = {
  stay: Stay;
  leaving: boolean;
  arriving: boolean;
};

export function todayForTrip(cities: City[], now = new Date()): string {
  const zone = cities.find((city) => city.timeZone)?.timeZone ?? "Asia/Tokyo";
  return calendarDateInZone(zone, now);
}

function stayCoversDate(stay: Stay, date: string): boolean {
  if (!stay.checkIn && !stay.checkOut) return true;
  const start = stay.checkIn ?? date;
  const end = stay.checkOut ?? date;
  if (stay.checkOut) return date >= start && date <= end;
  return date >= start;
}

/** Hotels for a city day, including a checkout and a check-in that share the transfer date. */
export function staysOnDay(stays: Stay[], cityId: string, date: string | null): DayStay[] {
  const cityStays = stays.filter((stay) => stay.cityId === cityId);
  if (cityStays.length === 0) return [];
  if (!date) {
    const first = cityStays[0];
    return first ? [{ stay: first, leaving: false, arriving: false }] : [];
  }
  return cityStays
    .filter((stay) => stayCoversDate(stay, date))
    .map((stay) => ({
      stay,
      leaving: stay.checkOut === date,
      arriving: stay.checkIn === date,
    }))
    .sort((a, b) => Number(b.leaving) - Number(a.leaving) || Number(a.arriving) - Number(b.arriving));
}

/** Hotel for a city night. Checkout morning is the leaving day, so the stay ends the night before. */
export function stayOnDay(stays: Stay[], cityId: string, date: string | null): Stay | null {
  const day = staysOnDay(stays, cityId, date);
  return day.find((entry) => !entry.leaving || entry.arriving)?.stay ?? null;
}

function toRad(value: number): number {
  return (value * Math.PI) / 180;
}

export function distanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function nearestCity(
  cities: City[],
  at: { latitude: number; longitude: number },
  maxKm = NEAR_KM,
): City | null {
  let best: City | null = null;
  let bestKm = maxKm;
  for (const city of cities) {
    if (city.latitude == null || city.longitude == null) continue;
    const km = distanceKm(at, { latitude: city.latitude, longitude: city.longitude });
    if (km <= bestKm) {
      best = city;
      bestKm = km;
    }
  }
  return best;
}
