import type { PlaceSuggestHit, PlaceSuggestResponse } from "../contract";
import { reserveGoogleSuggestCall } from "../llm-budget";
import { googleConfigured } from "../store";
import { googleMapsSearchUrl } from "./links";

const TIMEOUT_MS = 8_000;
const LIMIT = 6;

type Fetch = typeof fetch;

function autocompleteUrl(): string {
  return (process.env.GOOGLE_PLACES_AUTOCOMPLETE_URL?.trim() || "https://places.googleapis.com/v1/places:autocomplete").replace(
    /\/+$/,
    "",
  );
}

function nominatimUrl(): string {
  return (process.env.NOMINATIM_URL?.trim() || "https://nominatim.openstreetmap.org/search").replace(/\/+$/, "");
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && typeof (value as { text?: unknown }).text === "string") {
    return ((value as { text: string }).text).trim();
  }
  return "";
}

function queryWithCity(query: string, city?: string): string {
  const place = city?.trim() ?? "";
  if (!place) return query;
  if (query.toLowerCase().includes(place.toLowerCase())) return query;
  return `${query} ${place}`;
}

async function googleSuggest(
  query: string,
  city: string | undefined,
  fetchImpl: Fetch,
  userId?: string | null,
  country = "JP",
): Promise<PlaceSuggestHit[] | null> {
  if (!googleConfigured()) return null;
  if (!(await reserveGoogleSuggestCall(userId))) return null;
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim() ?? "";
  try {
    const response = await fetchImpl(autocompleteUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat",
      },
      body: JSON.stringify({
        input: queryWithCity(query, city),
        includedRegionCodes: [country.toLowerCase()],
        languageCode: "en",
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { suggestions?: unknown };
    if (!Array.isArray(payload.suggestions)) return [];
    const hits: PlaceSuggestHit[] = [];
    for (const row of payload.suggestions) {
      if (!row || typeof row !== "object") continue;
      const prediction = (row as { placePrediction?: unknown }).placePrediction;
      if (!prediction || typeof prediction !== "object") continue;
      const placeId = typeof (prediction as { placeId?: unknown }).placeId === "string" ? (prediction as { placeId: string }).placeId : "";
      const structured = (prediction as { structuredFormat?: { mainText?: unknown; secondaryText?: unknown } }).structuredFormat;
      const name = textOf(structured?.mainText) || textOf((prediction as { text?: unknown }).text);
      if (!name) continue;
      const area = textOf(structured?.secondaryText);
      const mapsUrl = placeId
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(placeId)}`
        : googleMapsSearchUrl(name, area || country);
      hits.push({ name, area, mapsUrl });
      if (hits.length >= LIMIT) break;
    }
    return hits;
  } catch {
    return null;
  }
}

async function osmSuggest(query: string, city: string | undefined, fetchImpl: Fetch, country: string): Promise<PlaceSuggestHit[]> {
  const url = new URL(nominatimUrl());
  url.searchParams.set("q", queryWithCity(query, city));
  url.searchParams.set("countrycodes", country.toLowerCase());
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", String(LIMIT));
  url.searchParams.set("addressdetails", "1");
  const response = await fetchImpl(url, {
    headers: { "user-agent": "NipponHQ/2 (trip companion)", accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Place lookup isn't responding");
  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) return [];
  const hits: PlaceSuggestHit[] = [];
  for (const row of payload) {
    if (!row || typeof row !== "object") continue;
    const item = row as { name?: unknown; lat?: unknown; lon?: unknown; address?: Record<string, unknown> };
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : "";
    if (!name) continue;
    const address = item.address ?? {};
    const area = [address.suburb, address.city, address.town, address.state]
      .filter((part): part is string => typeof part === "string" && part.trim() !== "")
      .slice(0, 2)
      .join(", ");
    const lat = Number(item.lat), lon = Number(item.lon);
    const pinned = item.lat != null && item.lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const mapsUrl = pinned ? googleMapsSearchUrl(`${lat},${lon}`, "") : googleMapsSearchUrl(name, area || country);
    hits.push({ name, area, mapsUrl });
    if (hits.length >= LIMIT) break;
  }
  return hits;
}

/** Destination place names for typeahead. Results are shown, not stored. */
export async function suggestPlaces(
  query: string,
  city?: string,
  fetchImpl: Fetch = fetch,
  userId?: string | null,
  country = "JP",
): Promise<PlaceSuggestResponse> {
  const google = await googleSuggest(query, city, fetchImpl, userId, country);
  if (google) return { results: google, source: "google" };
  return { results: await osmSuggest(query, city, fetchImpl, country), source: "openstreetmap" };
}
