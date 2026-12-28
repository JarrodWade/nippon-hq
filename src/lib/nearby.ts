import type { Mode } from "@/lib/destination";
import type { Bootstrap, Idea } from "./contract";
import { buildJourney } from "./journey";
import { journeyToday, planName } from "./journey-today";
import { directions, mapPoint, type Coordinates } from "./journey-places";
import { distanceKm } from "./trip-day";

export const FIX_LIFETIME = 5 * 60_000;
export type NearbyFix = {
  at: number;
  accuracy: number;
  distances: Map<string, number>;
};

// A route can contain several coordinates. Neither a viewport, city centre,
// name nor a Google place ID alone identifies a measurable destination.
export function savedPin(url: string | null) {
  if (!url || /\/maps\/dir(?:[/?#]|$)/i.test(url) || (url.match(/!3d/g)?.length ?? 0) > 1) return null;
  return mapPoint(url);
}

// Consume the one-shot reading synchronously. Only rounded distance bands
// for already saved pins survive the callback, never the phone's coordinates.
export function measurePins(ideas: Idea[], position: GeolocationPosition, now: number): NearbyFix | null {
  const { latitude, longitude, accuracy } = position.coords;
  const age = now - position.timestamp;
  if (!(age >= 0 && age <= 30_000 && accuracy > 0 && accuracy <= 200 &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null;
  const distances = new Map<string, number>();
  for (const { mapUrl } of ideas) {
    const pin = savedPin(mapUrl);
    if (pin && mapUrl) {
      const metres = distanceKm({ latitude, longitude }, pin) * 1000;
      if (Number.isFinite(metres)) distances.set(mapUrl, Math.ceil(metres / 50) * 50);
    }
  }
  return { distances, accuracy: Math.ceil(accuracy / 50) * 50, at: position.timestamp };
}

export function distanceLabel(metres: number, miles = false) {
  if (miles) return metres <= 100 ? "Within ~330 ft" : metres < 161 ? "~" + Math.round(metres * 3.28084) + " ft" : "~" + (metres / 1609.344).toFixed(1) + " mi";
  if (metres <= 100) return "Within ~100 m";
  return metres < 1000 ? `~${metres} m` : `~${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`;
}

// A rough walking allowance of 20 min/km, rounded up to five minutes.
// Don't extrapolate walks across distant cities or present routed ETAs.
function walkMinutes(metres: number) {
  return metres <= 2000 ? Math.max(5, Math.ceil(metres / 250) * 5) : null;
}

export type NextStop = { title: string; minutes: number; pin: Coordinates | null };

export function nextStop(trip: Bootstrap, now: Date, zone: string): NextStop | null {
  const today = journeyToday(buildJourney(trip, trip).days, trip.cities, now, zone, trip);
  const next = today?.next;
  if (!next || next.date !== today.today || next.arrival) return null;
  const minutes = Math.floor((next.instant - now.getTime()) / 60_000);
  if (minutes < 1 || minutes > 180) return null;
  const item = next.item;
  // Only allow a stop budget for a timed, pinned destination with a known
  // local clock. A departure needs boarding time we cannot infer.
  const place = item.kind === "idea" ? item.idea : item.kind === "hotel" ? item.stay : null;
  const city = place && trip.cities.find(c => c.id === place.cityId);
  const pin = place && city && city.timeZone === zone ? savedPin(place.mapUrl) : null;
  return { title: planName(item, false), minutes, pin };
}

export function nearbyPlace(idea: Idea, fix: NearbyFix, next: NextStop | null, mode?: Mode) {
  const url = idea.mapUrl;
  const metres = url && fix.distances.get(url);
  const pin = savedPin(url);
  if (!pin || typeof metres !== "number") return null;
  const walk = walkMinutes(metres + fix.accuracy);
  const onward = next?.pin && walkMinutes(distanceKm(pin, next.pin) * 1000);
  const spare = next && walk && onward ? Math.floor((next.minutes - walk - onward - 10) / 5) * 5 : null;
  const href = new URL(directions(`${pin.latitude},${pin.longitude}`, undefined, url, null, mode));
  if (walk) href.searchParams.set("travelmode", "walking");
  return { metres, walk, spare, href: href.toString() };
}
