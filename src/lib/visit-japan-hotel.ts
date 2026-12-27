import { reserveGoogleCall } from "./llm-budget";
import { googlePlacesUrl } from "./places/google";
import { getCity } from "./plan";
import { googleConfigured } from "./store";
import { formatVjwPhone, formatVjwPostalCode } from "./visit-japan-prep";

export type VisitJapanHotelLookup = {
  postalCode: string | null;
  address: string | null;
  phone: string | null;
  source: "google" | "osm" | null;
};

const HOTEL_FIELD_MASK = [
  "places.formattedAddress",
  "places.addressComponents",
  "places.internationalPhoneNumber",
  "places.nationalPhoneNumber",
].join(",");

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const TIMEOUT_MS = 8_000;

function cleanFormattedAddress(raw: string): string | null {
  const cleaned = raw
    .replace(/^Japan,?\s*/i, "")
    .replace(/^〒\s*\d{3}[-−ー]\d{4}\s*/, "")
    .replace(/,?\s*Japan$/i, "")
    .trim();
  return cleaned || null;
}

export function extractHotelDetailsFromGooglePlace(
  raw: Record<string, unknown>,
): Omit<VisitJapanHotelLookup, "source"> {
  const components = Array.isArray(raw.addressComponents) ? raw.addressComponents : [];
  let postalCode: string | null = null;
  for (const comp of components) {
    if (!comp || typeof comp !== "object") continue;
    const rec = comp as { types?: unknown; longText?: unknown; shortText?: unknown };
    const types = Array.isArray(rec.types) ? rec.types : [];
    if (!types.includes("postal_code")) continue;
    const rawCode =
      typeof rec.longText === "string"
        ? rec.longText
        : typeof rec.shortText === "string"
          ? rec.shortText
          : "";
    postalCode = formatVjwPostalCode(rawCode);
    if (postalCode) break;
  }

  const formatted = typeof raw.formattedAddress === "string" ? raw.formattedAddress : "";
  if (!postalCode && formatted) {
    postalCode = formatVjwPostalCode(formatted);
  }

  const rawPhone =
    typeof raw.internationalPhoneNumber === "string" && raw.internationalPhoneNumber.trim()
      ? raw.internationalPhoneNumber
      : typeof raw.nationalPhoneNumber === "string"
        ? raw.nationalPhoneNumber
        : "";
  const phone = formatVjwPhone(rawPhone);
  const address = formatted ? cleanFormattedAddress(formatted) : null;

  return { postalCode, address, phone };
}

export function extractHotelDetailsFromNominatim(
  raw: Record<string, unknown>,
): Omit<VisitJapanHotelLookup, "source"> {
  const addr =
    raw.address && typeof raw.address === "object"
      ? (raw.address as Record<string, unknown>)
      : null;
  const pick = (key: string) =>
    addr && typeof addr[key] === "string" ? (addr[key] as string).trim() : "";

  const postalCode = formatVjwPostalCode(pick("postcode"));
  const streetParts = [
    pick("house_number"),
    pick("road"),
    pick("neighbourhood") || pick("quarter") || pick("suburb"),
    pick("city_district"),
    pick("city") || pick("town") || pick("province"),
  ].filter(Boolean);
  const displayFallback =
    typeof raw.display_name === "string" ? cleanFormattedAddress(raw.display_name) : null;
  const address = streetParts.length > 0 ? streetParts.join(", ") : displayFallback;

  return { postalCode, address, phone: null };
}

async function queryGoogleHotel(
  query: string,
  cityId: string | null | undefined,
  userId?: string | null,
): Promise<Omit<VisitJapanHotelLookup, "source"> | null> {
  if (!googleConfigured()) return null;
  if (!(await reserveGoogleCall(userId))) return null;
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim() ?? "";
  if (!key) return null;

  const request: Record<string, unknown> = { textQuery: query, pageSize: 1 };
  if (cityId) {
    const city = await getCity(cityId);
    if (city?.latitude != null && city.longitude != null) {
      request.locationBias = {
        circle: { center: { latitude: city.latitude, longitude: city.longitude }, radius: 25000 },
      };
    }
  }

  try {
    const res = await fetch(googlePlacesUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": HOTEL_FIELD_MASK,
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { places?: unknown };
    const first = Array.isArray(payload.places) ? payload.places[0] : null;
    if (!first || typeof first !== "object") return null;
    return extractHotelDetailsFromGooglePlace(first as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function queryNominatimHotel(
  query: string,
): Promise<Omit<VisitJapanHotelLookup, "source"> | null> {
  try {
    const url = new URL(NOMINATIM_URL);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("countrycodes", "jp");
    url.searchParams.set("limit", "1");
    url.searchParams.set("q", query);

    const res = await fetch(url, {
      headers: {
        "user-agent": "NipponHQ/1.0 (+https://nipponhq.app)",
        "accept-language": "en",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as unknown;
    const first = Array.isArray(payload) ? payload[0] : null;
    if (!first || typeof first !== "object") return null;
    return extractHotelDetailsFromNominatim(first as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function lookupVisitJapanHotel(
  input: { name: string; city?: string | null; cityId?: string | null },
  userId?: string | null,
): Promise<VisitJapanHotelLookup> {
  const query = [input.name, input.city, "Japan"]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  if (!query) {
    return { postalCode: null, address: null, phone: null, source: null };
  }

  let postalCode: string | null = null;
  let address: string | null = null;
  let phone: string | null = null;
  let source: VisitJapanHotelLookup["source"] = null;

  const google = await queryGoogleHotel(query, input.cityId, userId);
  if (google && (google.postalCode || google.address || google.phone)) {
    postalCode = google.postalCode;
    address = google.address;
    phone = google.phone;
    source = "google";
  }

  if (!postalCode) {
    const osm = await queryNominatimHotel([input.name, input.city].filter(Boolean).join(" "));
    if (osm) {
      if (!postalCode && osm.postalCode) postalCode = osm.postalCode;
      if (!address && osm.address) address = osm.address;
      if (!source && (osm.postalCode || osm.address)) source = "osm";
    }
  }

  return { postalCode, address, phone, source };
}
