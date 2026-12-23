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

const inJapan = (place: Place) => place.country_code === "JP";
const isSettlement = (place: Place) => place.feature_code?.startsWith("PPL") ?? false;

async function search(name: string, language: "en" | "ja", japanOnly: boolean, fetchImpl: Fetch): Promise<Place[]> {
  const body = await askOpenMeteo(
    "search",
    { name, language, format: "json", count: "10", ...(japanOnly ? { countryCode: "JP" } : {}) },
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
    endings.map((ending) => name + ending).filter((full) => full.length > 1).map((full) => search(full, "ja", true, fetchImpl)),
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

async function searchLatin(name: string, fetchImpl: Fetch): Promise<Place[]> {
  // The worldwide list can fill up before it reaches a Japanese namesake, so Japan is asked separately.
  const [japan, world] = await Promise.all([search(name, "en", true, fetchImpl), search(name, "en", false, fetchImpl)]);
  const places = unique([...japan, ...world]);
  return [...places.filter(inJapan), ...places.filter((place) => !inJapan(place))];
}

async function findPlaces(query: string, fetchImpl: Fetch): Promise<Place[]> {
  const name = query.normalize("NFKC").trim();
  const key = name.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  let request = pending.get(key);
  if (!request) {
    const isJapanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name);
    request = (isJapanese ? searchJapanese(name, fetchImpl) : searchLatin(name, fetchImpl))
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
    latitude: place.latitude,
    longitude: place.longitude,
    timeZone: place.timezone ?? (inJapan(place) ? "Asia/Tokyo" : "UTC"),
  };
}

/** Up to six places, Japan first. Throws when the lookup service doesn't answer. */
export async function geocode(query: string, fetchImpl: Fetch = fetch): Promise<GeocodeResult[]> {
  return (await findPlaces(query, fetchImpl)).slice(0, MAX_RESULTS).map(toResult);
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

/** The best match in Japan, or null when there is none or it takes over three seconds. Never throws. */
export async function locateCity(name: string, fetchImpl: Fetch = fetch): Promise<GeocodeResult | null> {
  try {
    const query = name.trim().slice(0, 80);
    if (!query) return null;
    const places = await within(findPlaces(query, fetchImpl), LOCATE_MS);
    const best = places && bestInJapan(query, places);
    return best ? toResult(best) : null;
  } catch {
    return null;
  }
}
