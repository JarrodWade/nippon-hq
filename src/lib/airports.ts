import raw from "./airports.json";

// Bundled IATA list from OurAirports (public domain), with passenger city names
// and time zones from OpenFlights where those rows exist. No runtime API.

/** Compact row: city, country, region, time zone, and municipality when it differs from the city. */
type AirportRow = [string, string, string, string] | [string, string, string, string, string];

export type Airport = {
  code: string;
  city: string;
  municipality: string;
  country: string;
  region: string;
  tz: string;
};

const AIRPORTS = raw as unknown as Record<string, AirportRow>;

function rowToAirport(code: string, row: AirportRow): Airport {
  const [city, country, region, tz, municipality] = row;
  return {
    code,
    city,
    municipality: municipality || city,
    country,
    region,
    tz,
  };
}

export function lookupAirport(code: string): Airport | null {
  const key = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(key)) return null;
  const row = AIRPORTS[key];
  return row ? rowToAirport(key, row) : null;
}

export function airportCity(code: string): string {
  return lookupAirport(code)?.city ?? "";
}

export function airportTimeZone(code: string): string {
  return lookupAirport(code)?.tz ?? "";
}

function normalizePlaceName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const JAPAN_CITIES = new Set<string>();
const CITY_NAMES = (() => {
  const names = new Set<string>();
  for (const row of Object.values(AIRPORTS)) {
    const city = normalizePlaceName(row[0]);
    const municipality = normalizePlaceName(row[4] ?? row[0]);
    if (row[1] === "JP") {
      if (city) JAPAN_CITIES.add(city);
      if (municipality) JAPAN_CITIES.add(municipality);
    }
    if (city) names.add(city);
    if (municipality) names.add(municipality);
  }
  return names;
})();

const CITY_NAMES_BY_LENGTH = [...CITY_NAMES].sort((a, b) => b.length - a.length);

/** Also recognize regional domestic flights saved without airport codes. */
export function isJapaneseAirportCity(text: string): boolean {
  const name = normalizePlaceName(text);
  for (const city of JAPAN_CITIES) {
    if (name === city || name.startsWith(city + " ")) return true;
  }
  return false;
}

/** True when the saved text is a city name, not a confirmation airport code. */
export function looksLikeCityPlace(text: string): boolean {
  const normalized = normalizePlaceName(text);
  if (!normalized) return false;
  if (CITY_NAMES.has(normalized)) return true;
  for (const city of CITY_NAMES_BY_LENGTH) {
    if (normalized === city || normalized.startsWith(`${city} `)) return true;
  }
  return false;
}

