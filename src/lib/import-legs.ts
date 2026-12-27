import { lookupAirport } from "./airports";
import { citySeparatedByAnotherStop, findCity } from "./city-match";
import type { City, ImportItem } from "./contract";
import { isCalendarDate } from "./dates";
import { compareFlightsByDeparture, parseFlightPlace, parseFlightWhen } from "./flight-display";
import { stationCityName } from "./train-display";

export type PlannedImportStop = {
  key: string;
  city?: City;
  /** Canonical city name saved to the database (e.g. "Tokyo"). */
  name: string;
  /** User-facing label in Review (e.g. "Tokyo (2)" for a second visit). */
  displayName: string;
  dates: string[];
  indexes: number[];
  source: "bookings" | "flights";
  isSplitReturn: boolean;
};

export type ImportLegPlan = {
  stops: Map<string, PlannedImportStop>;
  missing: number[];
  /** Maps each selected hotel/idea item index to its resolved stop key. */
  itemStopKey: Map<number, string>;
};

function norm(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function stripVisitSuffix(name: string): string {
  return name.trim().replace(/\s*\(\d+\)\s*$/, "").trim();
}

/** Only include dates shown for this type. Discard stray fields from other booking types. */
export function bookingDates(item: ImportItem): string[] {
  const depart = item.departAt?.slice(0, 10);
  const arrive = item.arriveAt?.slice(0, 10);
  const dates = item.kind === "hotel" ? [item.checkIn, item.checkOut]
    : item.kind === "idea" ? [item.checkIn || depart]
    : item.kind === "train" ? [depart && isCalendarDate(depart) ? depart : item.checkIn, arrive]
    : [depart, arrive];
  return dates.filter((date): date is string => !!date && isCalendarDate(date)).sort();
}

function canonicalCityName(raw: string, existingCities: City[]): string {
  const base = stripVisitSuffix(raw);
  const existing = existingCities.find((c) => norm(c.name) === norm(base));
  return existing ? existing.name : base;
}

/**
 * Determine whether an airport place belongs to a destination city (on the trip, in Japan,
 * or matching a selected hotel/activity city) rather than an origin/transit hub like PHX/LAX/SFO.
 */
function destinationCityForAirport(
  place: string | null | undefined,
  existingCities: City[],
  bookingCityKeys: Set<string>,
): string | null {
  if (!place) return null;
  const parsed = parseFlightPlace(place);
  const airport = parsed.code ? lookupAirport(parsed.code) : null;
  const candidateCity = airport?.city || parsed.city;
  if (!candidateCity) return null;

  const existing = existingCities.find((c) => norm(c.name) === norm(candidateCity));
  if (existing) return existing.name;
  if (bookingCityKeys.has(norm(candidateCity))) return candidateCity;
  if (airport?.country === "JP") return airport.city;
  return null;
}

function destinationCityForStation(
  station: string | null | undefined,
  existingCities: City[],
  bookingCityKeys: Set<string>,
): string | null {
  if (!station) return null;
  const cityKey = stationCityName(station);
  if (!cityKey) return null;
  const existing = existingCities.find((c) => norm(c.name) === cityKey);
  if (existing) return existing.name;
  if (bookingCityKeys.has(cityKey)) {
    return cityKey.charAt(0).toUpperCase() + cityKey.slice(1);
  }
  return null;
}

type TransitWindow = {
  cityName: string;
  start: string;
  end: string;
};

/**
 * Derive destination city occupancy windows from chronological flight and train segments.
 * Example:
 *  - UA7945 LAX→NRT (arr Feb 12) .. NH63 HND→CTS (dep Feb 18) => Tokyo Feb 12–18
 *  - NH63 HND→CTS (arr Feb 18) .. NH60 CTS→HND (dep Feb 21) => Sapporo Feb 18–21
 *  - NH60 CTS→HND (arr Feb 21) .. UA7939 HND→SFO (dep Feb 23) => Tokyo Feb 21–23
 */
function deriveTransitWindows(
  items: ImportItem[],
  picked: boolean[],
  cities: City[],
  bookingCityKeys: Set<string>,
): TransitWindow[] {
  type LegEvent = {
    sortKey: string;
    fromCity: string | null;
    toCity: string | null;
    departDate: string | null;
    arriveDate: string | null;
  };

  const events: LegEvent[] = [];

  const flights = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item, idx }) => Boolean(picked[idx]) && item.kind === "flight")
    .sort((a, b) =>
      compareFlightsByDeparture(
        { id: String(a.idx), departAt: a.item.departAt, fromPlace: a.item.fromPlace ?? "" },
        { id: String(b.idx), departAt: b.item.departAt, fromPlace: b.item.fromPlace ?? "" },
      ),
    );

  for (const { item } of flights) {
    const depart = parseFlightWhen(item.departAt);
    const arrive = parseFlightWhen(item.arriveAt);
    const departDate = depart.date && isCalendarDate(depart.date) ? depart.date : null;
    const arriveDate = (arrive.date && isCalendarDate(arrive.date) ? arrive.date : null) ?? departDate;
    if (!departDate && !arriveDate) continue;
    const fromCity = destinationCityForAirport(item.fromPlace, cities, bookingCityKeys);
    const toCity = destinationCityForAirport(item.toPlace, cities, bookingCityKeys);
    if (!fromCity && !toCity) continue;
    events.push({
      sortKey: `${departDate ?? arriveDate}T${depart.time || "00:00"}`,
      fromCity,
      toCity,
      departDate,
      arriveDate,
    });
  }

  for (const [idx, item] of items.entries()) {
    if (!picked[idx] || item.kind !== "train") continue;
    const departDate = item.departAt?.slice(0, 10) ?? item.checkIn;
    const arriveDate = item.arriveAt?.slice(0, 10) ?? departDate;
    if (!departDate || !isCalendarDate(departDate)) continue;
    const fromCity = destinationCityForStation(item.fromPlace, cities, bookingCityKeys);
    const toCity = destinationCityForStation(item.toPlace, cities, bookingCityKeys);
    if (!fromCity && !toCity) continue;
    events.push({
      sortKey: `${departDate}T${item.departAt?.slice(11, 16) || "00:00"}`,
      fromCity,
      toCity,
      departDate,
      arriveDate: arriveDate && isCalendarDate(arriveDate) ? arriveDate : departDate,
    });
  }

  events.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const windows: TransitWindow[] = [];
  let active: { cityName: string; start: string } | null = null;

  for (const ev of events) {
    if (active && ev.fromCity && norm(ev.fromCity) === norm(active.cityName) && ev.departDate) {
      const end = ev.departDate >= active.start ? ev.departDate : active.start;
      windows.push({ cityName: active.cityName, start: active.start, end });
      active = null;
    } else if (active && ev.toCity && norm(ev.toCity) !== norm(active.cityName) && ev.departDate) {
      const end = ev.departDate >= active.start ? ev.departDate : active.start;
      windows.push({ cityName: active.cityName, start: active.start, end });
      active = null;
    }

    if (ev.toCity && ev.arriveDate) {
      if (!active || norm(active.cityName) !== norm(ev.toCity)) {
        active = { cityName: ev.toCity, start: ev.arriveDate };
      }
    }
  }

  return windows;
}

/**
 * Plan city stops for an import batch across both hotels/events and chronological flights/trains.
 * - Never stretches an existing city (e.g., Tokyo Feb 11–18) across another city (Sapporo Feb 18–21).
 * - Proposes explicit split-city legs such as "Tokyo (2) · Feb 21 – 23, 2027" with key "new:tokyo:2027-02-21".
 * - Preserves "new:<city>" keys for brand-new cities not yet on the trip.
 */
export function planImportStops(
  items: ImportItem[],
  picked: boolean[],
  cities: City[],
  choices: Record<number, string>,
): ImportLegPlan {
  const stops = new Map<string, PlannedImportStop>();
  const missing: number[] = [];
  const itemStopKey = new Map<number, string>();

  const bookingCityKeys = new Set<string>();
  items.forEach((item, index) => {
    if (!picked[index] || (item.kind !== "hotel" && item.kind !== "idea")) return;
    const raw = (choices[index] ?? item.city ?? "").trim();
    if (raw) bookingCityKeys.add(norm(stripVisitSuffix(raw)));
  });

  const existingCountFor = (baseName: string) =>
    cities.filter((c) => norm(c.name) === norm(baseName)).length;

  const findOrCreateNewStop = (
    baseName: string,
    dates: string[],
    source: "bookings" | "flights",
  ): PlannedImportStop => {
    const canonical = canonicalCityName(baseName, cities);
    const baseKey = norm(canonical);
    const existingSame = existingCountFor(canonical);
    const sorted = [...dates].sort();
    const start = sorted[0] ?? null;
    const end = sorted[sorted.length - 1] ?? start;

    if (existingSame === 0) {
      const key = `new:${baseKey}`;
      const existing = stops.get(key);
      if (existing) {
        existing.dates.push(...sorted);
        existing.dates.sort();
        if (source === "bookings") existing.source = "bookings";
        return existing;
      }
      const created: PlannedImportStop = {
        key,
        name: canonical,
        displayName: canonical,
        dates: [...sorted],
        indexes: [],
        source,
        isSplitReturn: false,
      };
      stops.set(key, created);
      return created;
    }

    // Split-city return stop (e.g. Tokyo (2) after Sapporo).
    // Merge into an existing proposed split stop for the same city if not separated by another city.
    for (const candidate of stops.values()) {
      if (candidate.city || norm(candidate.name) !== baseKey) continue;
      if (!start || candidate.dates.length === 0) {
        candidate.dates.push(...sorted);
        candidate.dates.sort();
        if (source === "bookings") candidate.source = "bookings";
        return candidate;
      }
      const candStart = candidate.dates[0]!;
      const candEnd = candidate.dates[candidate.dates.length - 1]!;
      const syntheticCity = {
        id: candidate.key,
        name: candidate.name,
        startDate: candStart,
        endDate: candEnd,
      } as City;
      if (!citySeparatedByAnotherStop(cities, syntheticCity, { start, end })) {
        candidate.dates.push(...sorted);
        candidate.dates.sort();
        if (source === "bookings") candidate.source = "bookings";
        return candidate;
      }
    }

    const existingProposedCount = [...stops.values()].filter(
      (s) => !s.city && norm(s.name) === baseKey,
    ).length;
    const visitNumber = existingSame + existingProposedCount + 1;
    const key = start ? `new:${baseKey}:${start}` : `new:${baseKey}:${visitNumber}`;
    const created: PlannedImportStop = {
      key,
      name: canonical,
      displayName: `${canonical} (${visitNumber})`,
      dates: [...sorted],
      indexes: [],
      source,
      isSplitReturn: true,
    };
    stops.set(key, created);
    return created;
  };

  // 1. Seed split-city or missing destination stops from chronological flights/trains.
  const transitWindows = deriveTransitWindows(items, picked, cities, bookingCityKeys);
  for (const win of transitWindows) {
    const matched = findCity(cities, win.cityName, { start: win.start, end: win.end });
    if (matched) {
      // Flights arriving/departing an existing stop do not force-create a stop,
      // and we avoid proposing unwanted date updates solely from transit transfer dates.
      continue;
    }
    // Only propose a flight-derived leg when it represents a real stay (at least 1 night or second visit).
    if (existingCountFor(win.cityName) > 0 || win.end > win.start) {
      findOrCreateNewStop(win.cityName, [win.start, win.end], "flights");
    }
  }

  // 2. Bind selected hotels and ideas to existing cities or proposed stops.
  items.forEach((item, index) => {
    if (!picked[index] || (item.kind !== "hotel" && item.kind !== "idea")) return;
    const rawName = (choices[index] ?? item.city ?? "").trim();
    if (!rawName) {
      if (item.kind === "hotel") missing.push(index);
      return;
    }
    const when = { start: item.checkIn, end: item.kind === "hotel" ? item.checkOut : null };
    const matched = findCity(cities, rawName, when);
    const dates = bookingDates(item);

    if (matched) {
      const key = matched.id;
      const stop = stops.get(key) ?? {
        key,
        city: matched,
        name: matched.name,
        displayName: matched.name,
        dates: [],
        indexes: [],
        source: "bookings" as const,
        isSplitReturn: false,
      };
      stop.dates.push(...dates);
      stop.dates.sort();
      stop.indexes.push(index);
      stops.set(key, stop);
      itemStopKey.set(index, key);
      return;
    }

    const proposed = findOrCreateNewStop(rawName, dates, "bookings");
    proposed.indexes.push(index);
    itemStopKey.set(index, proposed.key);
  });

  return { stops, missing, itemStopKey };
}

/** True if expanding `city` to `[range.startDate, range.endDate]` would overlap another dated city's interior. */
export function rangeCrossesAnotherCity(
  cities: City[],
  city: City | undefined,
  range: { startDate: string; endDate: string } | null,
): boolean {
  if (!city || !range) return false;
  return cities.some((other) => {
    if (other.id === city.id || !other.startDate) return false;
    const otherStart = other.startDate;
    const otherEnd = other.endDate ?? other.startDate;
    // Allow touching at transfer boundary (range.endDate === otherStart or range.startDate === otherEnd),
    // reject any interior overlap.
    return range.startDate < otherEnd && otherStart < range.endDate;
  });
}
