import type { City } from "./contract";
import { addDays } from "./dates";

function key(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function wordsOf(value: string): string {
  return ` ${key(value).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
}

function mentionsName(text: string, name: string): boolean {
  const needle = key(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return needle !== "" && wordsOf(text).includes(` ${needle} `);
}

export type HotelPlace = {
  name: string;
  notes?: string | null;
  mapUrl?: string | null;
  url?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
};

export type CityWhen = {
  start?: string | null;
  end?: string | null;
  date?: string | null;
};

function mapQueryText(mapUrl: string | null | undefined): string {
  if (!mapUrl) return "";
  try {
    const parsed = new URL(mapUrl);
    return parsed.searchParams.get("query") ?? parsed.searchParams.get("q") ?? "";
  } catch {
    return mapUrl;
  }
}

/** Drop the city the form appended to an automatic Maps search, so it does not look like an address. */
function placeText(hotel: HotelPlace, assignedName: string | undefined): string {
  let map = mapQueryText(hotel.mapUrl).trim();
  if (assignedName && map) {
    const suffix = ` ${assignedName}`.toLowerCase();
    if (map.toLowerCase().startsWith(hotel.name.trim().toLowerCase()) && map.toLowerCase().endsWith(suffix)) {
      map = map.slice(0, map.length - assignedName.length).trim();
    }
  }
  return [hotel.notes, map, hotel.url].filter((part) => typeof part === "string" && part.trim() !== "").join(" ");
}

function cityHint(cities: City[], text: string): City | null {
  if (!text.trim()) return null;
  const nameHits = cities.filter((city) => mentionsName(text, city.name));
  if (nameHits.length === 1) return nameHits[0] ?? null;
  if (nameHits.length > 1) {
    const unique = new Set(nameHits.map((city) => key(city.name)));
    if (unique.size === 1) return null;
    return nameHits.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
  }
  const regionHits = cities.filter((city) => city.region && mentionsName(text, city.region));
  const unique = new Set(regionHits.map((city) => key(city.region)));
  if (regionHits.length === 1 && unique.size === 1) return regionHits[0] ?? null;
  return null;
}

function hotelNights(hotel: HotelPlace): { start: string; end: string } | null {
  if (!hotel.checkIn && !hotel.checkOut) return null;
  const start = hotel.checkIn ?? hotel.checkOut!;
  const lastNight = hotel.checkOut && hotel.checkOut !== start ? addDays(hotel.checkOut, -1) : (hotel.checkOut ?? start);
  return { start, end: lastNight < start ? start : lastNight };
}

function cityNights(city: City): { start: string; end: string } | null {
  if (!city.startDate) return null;
  const end = city.endDate ?? city.startDate;
  return { start: city.startDate, end };
}

function rangesOverlap(a: { start: string; end: string }, b: { start: string; end: string }): boolean {
  return a.start <= b.end && b.start <= a.end;
}

/** Checkout morning of one stay and check-in of the next city share a date. That day is a transfer, not a home. */
function transferOnly(hotel: HotelPlace, city: City): boolean {
  if (!hotel.checkOut || !city.startDate || !city.endDate) return false;
  if (hotel.checkOut === city.startDate && hotel.checkIn !== city.startDate) return true;
  if (hotel.checkIn === city.endDate && hotel.checkOut !== city.endDate && city.startDate !== city.endDate) return true;
  return false;
}

function dateCity(cities: City[], hotel: HotelPlace): City | null {
  const nights = hotelNights(hotel);
  if (!nights) return null;
  const hits = cities.filter((city) => {
    const span = cityNights(city);
    return span !== null && rangesOverlap(nights, span) && !transferOnly(hotel, city);
  });
  return hits.length === 1 ? hits[0]! : null;
}

function cityFitsHotel(city: City, hotel: HotelPlace, assignedName: string | undefined): boolean {
  const text = `${hotel.name} ${placeText(hotel, assignedName)}`;
  if (mentionsName(text, city.name)) return true;
  if (city.region && mentionsName(text, city.region)) {
    return true;
  }
  const nights = hotelNights(hotel);
  const span = cityNights(city);
  return Boolean(nights && span && rangesOverlap(nights, span) && !transferOnly(hotel, city));
}

function whenRange(when?: CityWhen): { start: string; end: string } | null {
  if (!when) return null;
  if (when.date) return { start: when.date, end: when.date };
  if (!when.start && !when.end) return null;
  const start = when.start ?? when.end!;
  const end = when.end ?? when.start!;
  return { start, end: end < start ? start : end };
}

function citiesOnDates(cities: City[], when?: CityWhen): City[] {
  const range = whenRange(when);
  if (!range) return [];
  return cities.filter((city) => {
    const span = cityNights(city);
    return span !== null && rangesOverlap(range, span);
  });
}

function pickByDates(candidates: City[], when?: CityWhen): City | null {
  const hits = citiesOnDates(candidates, when);
  if (hits.length === 1) return hits[0] ?? null;
  const range = whenRange(when);
  if (!range || hits.length === 0) return null;
  return hits.find((city) => city.startDate === range.start) ?? null;
}

/**
 * Prefer hotel name and address evidence. Dates can disambiguate repeated visits
 * to a city, but a city window alone cannot override an explicit location.
 * A checkout that lands on another city's first day is a transfer, not a reason to keep the hotel there.
 * An explicit city stays unless that city is clearly wrong and another match is clear.
 */
export function cityForHotel(
  cities: City[],
  hotel: HotelPlace,
  assignedCityId: string,
  options: { explicit?: boolean } = {},
): string {
  const assigned = cities.find((city) => city.id === assignedCityId) ?? null;
  const assignedName = assigned?.name;
  const dated = dateCity(cities, hotel);
  const fromDates = dated && (!options.explicit || !assigned || key(dated.name) === key(assigned.name))
    ? dated : null;
  const fromName = cityHint(cities, hotel.name);
  const fromPlace = cityHint(cities, placeText(hotel, assignedName));
  const match = fromName ?? fromPlace ?? fromDates;
  if (!match) return assignedCityId;
  if (!assigned || match.id === assigned.id) return match.id;

  const assignedFits = cityFitsHotel(assigned, hotel, assignedName);
  const matchClear = Boolean(fromDates || fromName || fromPlace);
  const currentWrong =
    !assignedFits ||
    Boolean(fromDates && fromDates.id !== assigned.id) ||
    Boolean(fromName && fromName.id !== assigned.id);

  if (options.explicit && !(currentWrong && matchClear)) return assigned.id;
  if (currentWrong && matchClear) return match.id;
  return assigned.id;
}

/** A trip can stop in one city twice. The second stop reads as "Tokyo (2)". */
export function labelCities(cities: City[]): { label: string; city: City }[] {
  const seen = new Map<string, number>();
  return cities.map((city) => {
    const n = (seen.get(key(city.name)) ?? 0) + 1;
    seen.set(key(city.name), n);
    return { label: n === 1 ? city.name : `${city.name} (${n})`, city };
  });
}

export function cityLabel(cities: City[], city: City): string {
  return labelCities(cities).find((entry) => entry.city.id === city.id)?.label ?? city.name;
}

/**
 * True when an existing city stop is separated from `when` by at least one other dated city
 * (for example, Tokyo Feb 11–18 separated from Tokyo Feb 21–23 by Sapporo Feb 18–21).
 * In that case, a booking must propose a second stop ("Tokyo (2)") rather than stretching Tokyo (1).
 */
export function citySeparatedByAnotherStop(cities: City[], target: City, when?: CityWhen): boolean {
  const range = whenRange(when);
  if (!range || !target.startDate) return false;
  const targetStart = target.startDate;
  const targetEnd = target.endDate ?? target.startDate;
  if (range.start >= targetStart && range.end <= targetEnd) return false;

  const afterTarget = range.start >= targetEnd;
  const beforeTarget = range.end <= targetStart;
  if (!afterTarget && !beforeTarget) return false;

  return cities.some((other) => {
    if (other.id === target.id || !other.startDate) return false;
    const otherStart = other.startDate;
    const otherEnd = other.endDate ?? other.startDate;
    if (afterTarget) {
      return otherStart < range.start && otherEnd > targetEnd;
    }
    return otherStart < targetStart && otherEnd > range.end;
  });
}

export function findCity(cities: City[], name: string, when?: CityWhen): City | null {
  const wanted = key(name);
  if (!wanted) return null;
  const labeled = labelCities(cities);
  const byLabel = labeled.find((entry) => key(entry.label) === wanted);
  if (byLabel && wanted !== key(byLabel.city.name)) return byLabel.city;

  const nameHits = cities.filter((city) => key(city.name) === wanted);
  if (nameHits.length === 1) {
    const only = nameHits[0]!;
    if (when && citySeparatedByAnotherStop(cities, only, when)) return null;
    return only;
  }
  if (nameHits.length > 1) return pickByDates(nameHits, when);
  return byLabel?.city ?? null;
}

export function noSuchCity(cities: City[], name: string): string {
  if (cities.length === 0) return `"${name}" isn't on the trip. There are no cities yet, so add one first.`;
  const same = cities.filter((city) => key(city.name) === key(name));
  const listed = labelCities(cities)
    .map((entry) => entry.label)
    .join(", ");
  if (same.length > 1) {
    return `"${name}" is on the trip more than once. Use the dates or a label such as ${cityLabel(cities, same[1]!)}. Cities: ${listed}.`;
  }
  return `"${name}" isn't on the trip. Cities: ${listed}.`;
}

export function mentionedCity(cities: City[], text: string, when?: CityWhen): City | null {
  const labeled = labelCities(cities);
  const labelHits = labeled.filter((entry) => key(entry.label) !== key(entry.city.name) && mentionsName(text, entry.label));
  if (labelHits.length === 1) return labelHits[0]!.city;

  const words = ` ${key(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const hits = cities.filter((city) => {
    const name = key(city.name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return name !== "" && words.includes(` ${name} `);
  });
  if (hits.length === 0) return pickByDates(cities, when);
  const bestName = hits.sort((a, b) => b.name.length - a.name.length)[0]!;
  const same = hits.filter((city) => key(city.name) === key(bestName.name));
  if (same.length === 1) {
    const only = same[0]!;
    if (when && citySeparatedByAnotherStop(cities, only, when)) return null;
    return only;
  }
  return pickByDates(same, when);
}
