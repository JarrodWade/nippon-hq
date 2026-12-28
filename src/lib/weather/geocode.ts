import { countries } from "../countries";
import { z } from "zod";
import type { GeocodeResult } from "@/lib/contract";
import { askOpenMeteo, BoundedMap, within, type Fetch } from "./open-meteo";

const MAX_RESULTS = 6;
const TIMEOUT_MS = 5000;
const LOCATE_MS = 3000;

const placeSchema = z.object({
  id: z.number(),
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string().optional(),
  country_code: z.string().optional(),
  country: z.string().optional(),
  admin1: z.string().optional(),
  feature_code: z.string().optional(),
  population: z.number().optional(),
});
type Place = z.infer<typeof placeSchema>;
const searchSchema = z.object({ results: z.array(placeSchema).optional() });

const cache = new BoundedMap<Place[]>(200);
const pending = new Map<string, Promise<Place[]>>();

export function resetGeocodeForTests(): void {
  cache.clear();
  pending.clear();
}

// Normalize US postal abbreviations when a booking supplies "City, ST".
const states = new Map("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming".split("|").map(row => [row.slice(0, 2), row.slice(3)]));
function matchesQualifier(place: Place, part: string) {
  const q = part.trim().toUpperCase();
  if (place.country_code === "US") {
    if (q === "US" || q === "USA") return true;
    if (states.has(q)) return states.get(q) === place.admin1;
  }
  return [place.admin1, place.country, place.country_code].some(v => v && plain(v) === plain(q));
}

const inJapan = (place: Place) => place.country_code === "JP";
const isSettlement = (place: Place) => place.feature_code?.startsWith("PPL") ?? false;

async function search(name: string, language: "en" | "ja", country: string | null, fetchImpl: Fetch): Promise<Place[]> {
  const body = await askOpenMeteo(
    "search",
    { name, language, format: "json", count: "10", ...(country ? { countryCode: country } : {}) },
    { fetchImpl, timeoutMs: TIMEOUT_MS },
  );
  return searchSchema.parse(body).results ?? [];
}

function unique(places: Place[]): Place[] {
  return [...new Map(places.map((place) => [place.id, place])).values()];
}

/**
 * Japanese names match only with language=ja and only in full: 札幌 finds nothing, 札幌市 finds Sapporo.
 * So the municipal endings are tried too, and the matches are read back in English for the rest of the app.
 */
async function searchJapanese(name: string, fetchImpl: Fetch): Promise<Place[]> {
  const endings = /[都市町村区県府]$/u.test(name) && name.length > 2 ? [""] : ["", "市", "都", "町", "村"];
  const found = await Promise.all(
    endings.map((ending) => name + ending).filter((full) => full.length > 1).map((full) => search(full, "ja", "JP", fetchImpl)),
  );
  const largestFirst = unique(found.flat()).sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
  return Promise.all(
    largestFirst.slice(0, MAX_RESULTS).map(async (place) => {
      try {
        const body = await askOpenMeteo(
          "place",
          { id: String(place.id), language: "en" },
          { fetchImpl, timeoutMs: TIMEOUT_MS },
        );
        return placeSchema.parse(body);
      } catch {
        return place;
      }
    }),
  );
}

async function searchLatin(name: string, fetchImpl: Fetch, country: string): Promise<Place[]> {
  // Ask separately so the preferred country is represented even for common names.
  const [local, world] = await Promise.all([search(name, "en", country, fetchImpl), search(name, "en", null, fetchImpl)]);
  const places = unique([...local, ...world]);
  const preferred = places.filter(p => p.country_code === country);
  const others = places.filter(p => p.country_code !== country);
  // Keep cross-border choices visible for mixed itineraries.
  return [...preferred.slice(0, 4), ...others, ...preferred.slice(4)];
}

async function findPlaces(query: string, fetchImpl: Fetch, country: string): Promise<Place[]> {
  const name = query.normalize("NFKC").trim();
  const key = country + ":" + name.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  let request = pending.get(key);
  if (!request) {
    const isJapanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name);
    request = (isJapanese ? searchJapanese(name, fetchImpl) : searchLatin(name, fetchImpl, country))
      .then((places) => {
        cache.set(key, places);
        return places;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return request;
}

function toResult(place: Place): GeocodeResult {
  return {
    name: place.name,
    region: place.admin1 ?? "",
    country: place.country ?? "",
    countryCode: place.country_code && countries.includes(place.country_code) ? place.country_code : undefined,
    latitude: place.latitude,
    longitude: place.longitude,
    timeZone: place.timezone ?? (inJapan(place) ? "Asia/Tokyo" : ""),
  };
}

/** Up to six places, preferred country first. Throws when the lookup service doesn't answer. */
export async function geocode(query: string, fetchImpl: Fetch = fetch, country = "JP"): Promise<GeocodeResult[]> {
  const [name, ...qualifiers] = query.split(",").map(s => s.trim());
  if (!name) return [];
  const places = await findPlaces(name, fetchImpl, country);
  return places.filter(p => qualifiers.every(q => !q || matchesQualifier(p, q))).slice(0, MAX_RESULTS).map(toResult);
}

/** "Kōyasan", "Koya-san" and "Shibuya City" compare equal to what people type. */
function plain(name: string): string {
  return name
    .split(",")[0]!
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\s-](city|town|village|shi)\s*$/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function bestInJapan(name: string, places: Place[]): Place | null {
  const wanted = plain(name);
  const japan = places.filter(inJapan);
  const sameName = japan.filter((place) => plain(place.name) === wanted);
  if (sameName.length > 0) return sameName.find(isSettlement) ?? sameName[0]!;
  // A loose Japanese match is worse than none when the name belongs to a place abroad.
  if (places.some((place) => !inJapan(place) && plain(place.name) === wanted)) return null;
  return japan.find(isSettlement) ?? japan[0] ?? null;
}

/** Avoid guessing between similarly named places. Keep legacy Japanese name handling. Never throws. */
export async function locateCity(name: string, fetchImpl: Fetch = fetch, country = "JP"): Promise<GeocodeResult | null> {
  try {
    const query = name.trim().slice(0, 80);
    if (!query) return null;
    const [city, ...qualifiers] = query.split(",").map(s => s.trim());
    const places = await within(findPlaces(city, fetchImpl, country), LOCATE_MS);
    if (!places) return null;
    const matches = places.filter(p => plain(p.name) === plain(city) && qualifiers.every(q => matchesQualifier(p, q)));
    const local = matches.filter(p => p.country_code === country);
    const candidates = local.length ? local : matches;
    const towns = candidates.filter(isSettlement);
    const pool = towns.length ? towns : candidates;
    const best = country === "JP" && !qualifiers.length && !matches.length
      ? bestInJapan(query, places) : pool.length === 1 ? pool[0] : null;
    return best ? toResult(best) : null;
  } catch {
    return null;
  }
}
