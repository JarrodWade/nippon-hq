import type { City, Train } from "./contract";
import { addDays, daysBetween } from "./dates";
import { clockMinutes } from "./duration";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Station names that belong to a trip city even when the ticket uses the JR name. */
const STATION_CITIES: Record<string, string> = {
  tokyo: "tokyo",
  "tokyo station": "tokyo",
  shinagawa: "tokyo",
  ueno: "tokyo",
  "shin yokohama": "tokyo",
  "shin-yokohama": "tokyo",
  yokohama: "tokyo",
  hakone: "hakone",
  "hakone yumoto": "hakone",
  odawara: "hakone",
  kyoto: "kyoto",
  "kyoto station": "kyoto",
  osaka: "osaka",
  "shin osaka": "osaka",
  "shin-osaka": "osaka",
  "shin大阪": "osaka",
  fukuoka: "fukuoka",
  hakata: "fukuoka",
  "hakata station": "fukuoka",
  hiroshima: "hiroshima",
  sapporo: "sapporo",
  nagoya: "nagoya",
  kobe: "kobe",
  "shin kobe": "kobe",
  "shin-kobe": "kobe",
  nara: "nara",
  kanazawa: "kanazawa",
  sendai: "sendai",
};

function key(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/\s+station$/i, "")
    .replace(/駅$/u, "");
}

export function isClockTime(value: string | null | undefined): boolean {
  return Boolean(value && TIME_RE.test(value));
}

export function stationCityName(station: string): string {
  const normalized = key(station);
  if (!normalized) return "";
  if (STATION_CITIES[normalized]) return STATION_CITIES[normalized]!;
  const dashed = normalized.replace(/-/g, " ");
  if (STATION_CITIES[dashed]) return STATION_CITIES[dashed]!;
  return normalized;
}

export function cityMatchesStation(city: City, station: string): boolean {
  const cityKey = key(city.name);
  const stationKey = key(station);
  if (!cityKey || !stationKey) return false;
  if (cityKey === stationKey) return true;
  if (stationCityName(station) === cityKey) return true;
  return stationKey.includes(cityKey) || cityKey.includes(stationKey);
}

export function trainArriveDate(train: Pick<Train, "date" | "arriveDate">): string | null {
  return train.arriveDate ?? train.date;
}

export function formatTrainLeg(train: Pick<Train, "origin" | "destination" | "departTime" | "arriveTime" | "seat">): string {
  const route = `${train.origin} to ${train.destination}`;
  const times =
    train.departTime && train.arriveTime
      ? `${train.departTime} → ${train.arriveTime}`
      : train.departTime || train.arriveTime || "";
  const seat = train.seat.trim() ? `Seat ${train.seat.trim()}` : "";
  return [route, times, seat].filter(Boolean).join(" · ");
}

type TrainIdentity = Pick<Train, "origin" | "destination"> &
  Partial<Pick<Train, "date" | "departTime" | "arriveDate" | "arriveTime" | "trainNumber" | "confirmation" | "car" | "seat" | "trainName">>;

export function sameTrainBooking(a: TrainIdentity, b: TrainIdentity): boolean {
  if (key(a.origin) !== key(b.origin) || key(a.destination) !== key(b.destination)) return false;
  // Saved rows can carry the ride date as their implicit same-day arrival.
  if ((a.arriveDate ?? a.date) !== (b.arriveDate ?? b.date)) return false;
  for (const field of ["date", "departTime", "arriveTime", "trainNumber", "car", "seat", "trainName"] as const) {
    if (key(a[field] ?? "") !== key(b[field] ?? "")) return false;
  }
  if (a.confirmation && b.confirmation) return key(a.confirmation) === key(b.confirmation);
  return Boolean(a.trainNumber || (a.date && a.departTime));
}

function cityCoversDate(city: City, date: string): boolean {
  if (!city.startDate) return false;
  const end = city.endDate ?? city.startDate;
  return city.startDate <= date && date <= end;
}

function stationHitsTripCity(cities: City[], station: string): boolean {
  return cities.some((city) => cityMatchesStation(city, station));
}

/**
 * Trains for one city day. A ride shows on the leaving city and the arriving city
 * when that city's calendar includes the matching date.
 */
export function trainsOnDay(trains: Train[], city: City, date: string | null, cities: City[] = []): Train[] {
  if (!date) return [];
  const tripCities = cities.length > 0 ? cities : [city];
  return trains
    .filter((train) => {
      const departDay = train.date;
      const arriveDay = trainArriveDate(train);
      const originHit = cityMatchesStation(city, train.origin) && departDay === date;
      const destHit = cityMatchesStation(city, train.destination) && arriveDay === date;
      if (originHit || destHit) return true;
      const unmatched =
        !stationHitsTripCity(tripCities, train.origin) && !stationHitsTripCity(tripCities, train.destination);
      return unmatched && cityCoversDate(city, date) && (departDay === date || arriveDay === date);
    })
    .sort((a, b) => (a.departTime ?? "").localeCompare(b.departTime ?? "") || a.id.localeCompare(b.id));
}

export function overnightArriveDate(date: string | null, departTime: string | null, arriveTime: string | null): string | null {
  if (!date || !departTime || !arriveTime) return date;
  return arriveTime < departTime ? addDays(date, 1) : date;
}

/** Booked ride length from saved Japan clocks. Null when either time is missing. */
export function trainDurationMinutes(
  train: Pick<Train, "date" | "departTime" | "arriveTime" | "arriveDate">,
): number | null {
  if (!train.date || !isClockTime(train.departTime) || !isClockTime(train.arriveTime)) return null;
  const arriveDate = train.arriveDate ?? overnightArriveDate(train.date, train.departTime, train.arriveTime) ?? train.date;
  const start = clockMinutes(train.departTime!);
  const end = clockMinutes(train.arriveTime!);
  if (start == null || end == null) return null;
  const minutes = daysBetween(train.date, arriveDate) * 24 * 60 + (end - start);
  return minutes > 0 ? minutes : null;
}
