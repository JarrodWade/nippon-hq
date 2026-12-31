import { z } from "zod";
import { savedOffer } from "../chat-recommendations";
import type { City, Stay } from "../contract";
import { cityCountry } from "../destination";
import { mapPoint, type Coordinates } from "../journey-places";
import { reserveGoogleCall } from "../llm-budget";
import { googleConfigured } from "../store";
import { distanceKm } from "../trip-day";
import { googlePlacesUrl } from "./google";
import { googleMapsSearchUrl } from "./links";

const listing = z.object({
  id: z.string().regex(/^[\w-]+$/),
  displayName: z.object({ text: z.string().trim().min(1) }),
  location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
  businessStatus: z.literal("OPERATIONAL"),
  formattedAddress: z.string().optional(),
  types: z.array(z.string()).default([]),
});
const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const contains = (s: string, name: string) => !!words(name) && (" " + words(s) + " ").includes(" " + words(name) + " ");

async function search(textQuery: string, regionCode: string | undefined, userId?: string | null, center?: Coordinates) {
  if (!(await reserveGoogleCall(userId))) return [];
  const response = await fetch(googlePlacesUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY!.trim(),
      "X-Goog-FieldMask": "places.id,places.displayName,places.location,places.businessStatus,places.formattedAddress,places.types",
    },
    body: JSON.stringify({
      textQuery, languageCode: "en", regionCode, pageSize: center ? 20 : 4,
      ...(center && { locationBias: { circle: { center, radius: 15000 } } }),
    }),
    signal: AbortSignal.timeout(3000),
    cache: "no-store",
  });
  if (!response.ok) return [];
  const data = z.object({ places: z.array(z.unknown()) }).safeParse(await response.json());
  return data.success ? data.data.places.flatMap(row => listing.safeParse(row).data ?? []) : [];
}

// Only resolve literal name matches. More open-ended questions, mixed requests,
// uncertain hotels and provider failures stay on the normal web search path.
export async function nearestBranch(
  query: { place: string; area?: string },
  plan: { stays: Stay[]; cities: City[] },
  userId?: string | null,
) {
  if (!googleConfigured()) return;
  const hotels = plan.stays.filter(s => !s.proposedStay).flatMap(s => {
    const city = plan.cities.find(c => c.id === s.cityId);
    if (query.area && !contains(s.name, query.area) && !contains(city?.name ?? "", query.area)) return [];
    return [{ name: s.name, city, pin: mapPoint(s.mapUrl) }];
  });
  if (hotels.length !== 1) return;
  const { name, city, pin } = hotels[0];
  const region = cityCountry(city);
  let origin = pin;
  if (!origin) {
    // Do not send booking metadata, map URLs, or conversational context.
    const safeName = /^[\p{L}\p{N} .,・&'’()-]{2,100}$/u;
    if (!safeName.test(name) || (city && !safeName.test(city.name)) || (!city && !query.area)) return;
    const results = await search([name, city?.name].filter(Boolean).join(" "), region, userId);
    const exact = results.filter(r => words(r.displayName.text) === words(name));
    if (exact.length !== 1) return;
    origin = exact[0].location;
  }
  const point = origin;
  const branches = await search(query.place, region, userId, point);
  const [best] = branches.filter(b => contains(b.displayName.text, query.place))
    .map(b => ({ b, km: distanceKm(point, b.location) }))
    .filter(r => r.km <= 15).sort((a, b) => a.km - b.km);
  if (!best) return;
  const { b, km } = best;
  const title = b.displayName.text;
  const category = b.types.some(t => ["coffee_shop", "cafe"].includes(t)) ? "coffee"
    : b.types.some(t => t === "food" || t.endsWith("restaurant")) ? "food" : "sites";
  const area = b.formattedAddress && b.formattedAddress.length <= 80 ? b.formattedAddress : undefined;
  const offer = savedOffer.safeParse({ kind: "places", items: [{ id: 1, title, category, area }] });
  if (!offer.success) return;
  const link = googleMapsSearchUrl(title, "").replaceAll("(", "%28").replaceAll(")", "%29") + "&query_place_id=" + b.id;
  const distance = km < 0.1 ? "under 100 m" : "about " + km.toFixed(1) + " km";
  return {
    text: "**" + title + "** is the closest match I found, " + distance + " in a straight line from your hotel. [Google Maps](" + link + ")",
    offer: offer.data,
  };
}
