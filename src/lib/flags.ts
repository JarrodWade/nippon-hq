import { lookupAirport } from "./airports";
import { parseFlightPlace } from "./flight-display";

const CITY_COUNTRY_CODES: Record<string, string> = {
  // Japan
  tokyo: "JP",
  kyoto: "JP",
  osaka: "JP",
  sapporo: "JP",
  hokkaido: "JP",
  niseko: "JP",
  hakone: "JP",
  hiroshima: "JP",
  fukuoka: "JP",
  kanazawa: "JP",
  nara: "JP",
  kamakura: "JP",
  takayama: "JP",
  nagoya: "JP",
  kobe: "JP",
  okinawa: "JP",
  yokohama: "JP",
  sendai: "JP",
  nikko: "JP",
  kawaguchiko: "JP",
  // Common international hubs
  "san francisco": "US",
  "los angeles": "US",
  "new york": "US",
  seattle: "US",
  chicago: "US",
  denver: "US",
  dallas: "US",
  atlanta: "US",
  boston: "US",
  honolulu: "US",
  "salt lake city": "US",
  portland: "US",
  vancouver: "CA",
  toronto: "CA",
  montreal: "CA",
  london: "GB",
  paris: "FR",
  amsterdam: "NL",
  frankfurt: "DE",
  zurich: "CH",
  rome: "IT",
  madrid: "ES",
  seoul: "KR",
  busan: "KR",
  taipei: "TW",
  "hong kong": "HK",
  bangkok: "TH",
  singapore: "SG",
  sydney: "AU",
  melbourne: "AU",
};

/** Convert a 2-letter ASCII ISO-3166 country code (e.g. "JP") to a flag emoji. */
export function countryCodeToFlag(iso2: string | null | undefined): string | null {
  if (!iso2) return null;
  const code = iso2.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const first = 0x1f1e6 + (code.charCodeAt(0) - 65);
  const second = 0x1f1e6 + (code.charCodeAt(1) - 65);
  return String.fromCodePoint(first, second);
}

/** Resolve a flag emoji for a flight origin/destination value (code or city name). */
export function flagForAirportPlace(place: string | null | undefined): string | null {
  if (!place) return null;
  const parsed = parseFlightPlace(place);
  if (parsed.code) {
    const airport = lookupAirport(parsed.code);
    if (airport?.country) {
      const flag = countryCodeToFlag(airport.country);
      if (flag) return flag;
    }
  }
  const normalized = (parsed.city || place).trim().toLowerCase();
  if (CITY_COUNTRY_CODES[normalized]) {
    return countryCodeToFlag(CITY_COUNTRY_CODES[normalized]);
  }
  for (const [city, iso2] of Object.entries(CITY_COUNTRY_CODES)) {
    if (normalized.includes(city)) return countryCodeToFlag(iso2);
  }
  return null;
}

/** Resolve a flag emoji for a trip city stop, defaulting to Japan in Nippon HQ. */
export function flagForCityName(cityName: string | null | undefined): string {
  const normalized = (cityName ?? "").trim().toLowerCase();
  if (normalized) {
    if (CITY_COUNTRY_CODES[normalized]) {
      return countryCodeToFlag(CITY_COUNTRY_CODES[normalized]) ?? "🇯🇵";
    }
    for (const [city, iso2] of Object.entries(CITY_COUNTRY_CODES)) {
      if (normalized.includes(city)) {
        return countryCodeToFlag(iso2) ?? "🇯🇵";
      }
    }
  }
  return "🇯🇵";
}

/** Unique country flags represented across a trip's cities. Defaults to ["🇯🇵"]. */
export function tripFlags(cityNames?: string[]): string[] {
  if (!cityNames || cityNames.length === 0) return ["🇯🇵"];
  const seen = new Set<string>();
  for (const name of cityNames) {
    if (name.trim()) seen.add(flagForCityName(name));
  }
  return seen.size > 0 ? [...seen] : ["🇯🇵"];
}
