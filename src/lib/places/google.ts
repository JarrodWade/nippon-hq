import type { GooglePlace } from "../contract";
import { GOOGLE_LIMIT_MESSAGE, reserveGoogleCall } from "../llm-budget";
import { getCity } from "../plan";
import { googleConfigured } from "../store";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.googleMapsUri",
  "places.rating",
  "places.userRatingCount",
  "places.priceRange",
  "places.currentOpeningHours.openNow",
  "places.goodForGroups",
  "places.reservable",
  "places.reviewSummary",
].join(",");

const TIMEOUT_MS = 15_000;

export function googlePlacesUrl(): string {
  return (process.env.GOOGLE_PLACES_URL?.trim() || "https://places.googleapis.com/v1/places:searchText").replace(
    /\/+$/,
    "",
  );
}

type Localized = { text?: unknown };
type Money = { currencyCode?: unknown; units?: unknown; nanos?: unknown };

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as Localized).text === "string") {
    return (value as Localized).text as string;
  }
  return "";
}

function moneyOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const money = value as Money;
  const units = money.units === undefined || money.units === null ? "" : String(money.units);
  if (!units) return null;
  const code = typeof money.currencyCode === "string" ? money.currencyCode : "";
  return code ? `${code} ${units}` : units;
}

function priceRangeOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const range = value as { startPrice?: unknown; endPrice?: unknown };
  const start = moneyOf(range.startPrice);
  const end = moneyOf(range.endPrice);
  if (start && end) return `${start}–${end}`;
  if (start) return `${start}+`;
  if (end) return `up to ${end}`;
  return null;
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return value;
  } catch {
    return null;
  }
  return null;
}

function mapPlace(raw: Record<string, unknown>): GooglePlace | null {
  const placeId = typeof raw.id === "string" ? raw.id : "";
  const name = textOf(raw.displayName);
  const mapsUrl = httpUrl(raw.googleMapsUri);
  if (!placeId || !name || !mapsUrl) return null;
  const hours = raw.currentOpeningHours && typeof raw.currentOpeningHours === "object"
    ? (raw.currentOpeningHours as { openNow?: unknown })
    : null;
  const summary = raw.reviewSummary && typeof raw.reviewSummary === "object"
    ? (raw.reviewSummary as Record<string, unknown>)
    : null;
  const reviewsUrl = summary ? httpUrl(summary.reviewsUri) : null;
  const reviewSummary =
    summary && reviewsUrl
      ? {
          text: textOf(summary.text),
          disclosure: textOf(summary.disclosureText),
          reviewsUrl,
          reportUrl: httpUrl(summary.flagContentUri),
        }
      : null;
  return {
    placeId,
    name,
    mapsUrl,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    ratingCount: typeof raw.userRatingCount === "number" ? Math.trunc(raw.userRatingCount) : null,
    priceRange: priceRangeOf(raw.priceRange),
    openNow: typeof hours?.openNow === "boolean" ? hours.openNow : null,
    goodForGroups: typeof raw.goodForGroups === "boolean" ? raw.goodForGroups : null,
    reservable: typeof raw.reservable === "boolean" ? raw.reservable : null,
    reviewSummary,
  };
}

export async function lookupGooglePlace(
  input: {
    name: string;
    area?: string;
    cityId?: string | null;
  },
  userId?: string | null,
): Promise<{ status: number; body: { place: GooglePlace | null } | { error: string } }> {
  if (!googleConfigured()) return { status: 404, body: { error: "Not found" } };
  if (!(await reserveGoogleCall(userId))) return { status: 429, body: { error: GOOGLE_LIMIT_MESSAGE } };

  const key = process.env.GOOGLE_PLACES_API_KEY?.trim() ?? "";
  const query = [input.name, input.area].map((part) => part?.trim()).filter(Boolean).join(" ");
  const request: Record<string, unknown> = { textQuery: query, pageSize: 1 };
  if (input.cityId) {
    const city = await getCity(input.cityId);
    if (city?.latitude != null && city.longitude != null) {
      request.locationBias = {
        circle: { center: { latitude: city.latitude, longitude: city.longitude }, radius: 20000 },
      };
    }
  }

  try {
    const response = await fetch(googlePlacesUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return { status: 200, body: { place: null } };
    const payload = (await response.json()) as { places?: unknown };
    const first = Array.isArray(payload.places) ? payload.places[0] : null;
    const place = first && typeof first === "object" ? mapPlace(first as Record<string, unknown>) : null;
    return { status: 200, body: { place } };
  } catch {
    return { status: 200, body: { place: null } };
  }
}
