import type { City, Stay } from "./contract";
import { addDays, calendarDateInZone } from "./dates";

const NEAR_KM = 80;

export function dayDate(startDate: string | null, dayNumber: number): string | null {
  if (!startDate || dayNumber < 1) return null;
  return addDays(startDate, dayNumber - 1);
}

export function cityForDate(cities: City[], date: string): City | null {
  return (
    cities.find((city) => city.startDate && city.endDate && city.startDate <= date && date <= city.endDate) ?? null
  );
}

export function todayForTrip(cities: City[], now = new Date()): string {
  const zone = cities.find((city) => city.timeZone)?.timeZone ?? "Asia/Tokyo";
  return calendarDateInZone(zone, now);
}

/** Hotel for a city day. Checkout morning is the leaving day, so the stay ends the night before. */
export function stayOnDay(stays: Stay[], cityId: string, date: string | null): Stay | null {
  const cityStays = stays.filter((stay) => stay.cityId === cityId);
  if (cityStays.length === 0) return null;
  if (!date) return cityStays[0] ?? null;
  return (
    cityStays.find((stay) => {
      if (!stay.checkIn && !stay.checkOut) return true;
      const start = stay.checkIn ?? date;
      const end = stay.checkOut ?? date;
      if (stay.checkOut) return date >= start && date < end;
      return date >= start;
    }) ?? null
  );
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
