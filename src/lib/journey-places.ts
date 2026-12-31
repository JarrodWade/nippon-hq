import type { Mode } from "@/lib/destination";
import type { City, Idea } from "./contract";
import { googleMapsSearchUrl } from "./places/links";
import { distanceKm } from "./trip-day";

export type Coordinates = { latitude: number; longitude: number };

function mapsLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return /(^|\.)google\.(com|co\.jp)$/i.test(url.hostname) && url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function mapText(value: string | null) {
  const url = mapsLink(value);
  if (!url) return "";
  const place = url.pathname.match(/\/place\/([^/]+)/)?.[1];
  try {
    return url.searchParams.get("query") || url.searchParams.get("q") || decodeURIComponent(place ?? "").replaceAll("+", " ");
  } catch {
    return "";
  }
}

// A Maps viewport (@lat,lng) need not be the pin. Only use an explicit point.
export function mapPoint(value: string | null): Coordinates | null {
  const url = mapsLink(value);
  if (!url) return null;
  const pair = url.pathname.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) ??
    mapText(value).match(/^(-?[\d.]+),\s*(-?[\d.]+)$/);
  if (!pair) return null;
  const latitude = Number(pair[1]);
  const longitude = Number(pair[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

export function cityHint(text: string, cities: City[]) {
  const words = (s: string) => " " + s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const names = new Set(cities.filter(c => words(text).includes(words(c.name))).map(c => c.name));
  return names.size === 1 ? [...names][0] : "";
}

export function ideaLocation(idea: Idea, cities: City[], here?: Coordinates) {
  const name = cityHint(idea.area, cities) || cityHint(mapText(idea.mapUrl), cities) ||
    cities.find(c => c.id === idea.cityId)?.name || cityHint(idea.title, cities);
  const city = cities.find(c => c.name === name && c.latitude != null && c.longitude != null);
  const point = mapPoint(idea.mapUrl);
  const coords = point ?? (city ? { latitude: city.latitude!, longitude: city.longitude! } : null);
  // Keep a searchable area even on trips with no saved city records.
  const label = name || idea.area.split(",").map(part => part.trim()).filter(part => !/^(Japan|Taiwan|USA)$/i.test(part)).at(-1) || "";
  return { label, approximate: !point, km: here && coords ? distanceKm(here, coords) : null };
}

// For a saved route the next transfer starts at its destination, or ends
// at its origin. Never carry the opposite station's pin across that boundary.
export function placeId(mapUrl: string | null | undefined, endpoint: string) {
  const url = mapsLink(mapUrl ?? null);
  if (!url) return null;
  const params = url.searchParams;
  if (/^\/maps\/dir(?:\/|$)/.test(url.pathname)) {
    for (const side of ["origin", "destination"]) {
      if (params.get(side) === endpoint) return params.get(side + "_place_id");
    }
    return null;
  }
  return params.get("query_place_id");
}

// The fallback autocomplete stores its point as a Maps search. Keep that
// point for routing and distance, but open a named search for the place card.
// Match only the generated format so shared links and Google IDs stay intact.
export function activityMapLink(idea: Pick<Idea, "title" | "area" | "mapUrl">, city: string) {
  const point = mapPoint(idea.mapUrl);
  if (!point || idea.mapUrl?.trim() !== googleMapsSearchUrl(`${point.latitude},${point.longitude}`, "")) {
    return idea.mapUrl;
  }
  return googleMapsSearchUrl(placeQuery(idea.title, idea.area, city, null), "");
}

// Prefer the original pin (including shared short links). For a saved leg
// open just its destination, leaving the complete route available separately.
export function googleMapsLocation(query: string, mapUrl: string | null) {
  const saved = mapUrl?.trim();
  if (saved && /^https:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/i.test(saved)) return saved;
  const url = mapsLink(saved ?? null);
  if (saved && url && (/^\/maps(?:\/|$)/.test(url.pathname) || url.hostname.startsWith("maps."))) {
    const destination = url.searchParams.get("destination") || url.searchParams.get("daddr");
    if (!destination && !/^\/maps\/dir(?:\/|$)/.test(url.pathname)) return saved;
    const location = new URL(googleMapsSearchUrl(destination || query, ""));
    const id = url.searchParams.get("destination_place_id");
    if (id && destination) location.searchParams.set("query_place_id", id);
    return location.href;
  }
  return googleMapsSearchUrl(query, "");
}

export function directions(to: string, from?: string, mapUrl?: string | null, originMapUrl?: string | null, mode: Mode = "transit") {
  const params = new URLSearchParams({ api: "1", destination: to, travelmode: mode });
  if (from) params.set("origin", from);
  const originId = from && placeId(originMapUrl, from);
  if (originId) params.set("origin_place_id", originId);
  const id = placeId(mapUrl, to);
  if (id) params.set("destination_place_id", id);
  return "https://www.google.com/maps/dir/?" + params;
}

export function travelRoute(idea: Idea) {
  const url = idea.category === "travel" && mapsLink(idea.mapUrl);
  if (!url || !/^\/maps\/dir(?:\/|$)/.test(url.pathname)) return null;
  const from = url.searchParams.get("origin");
  const to = url.searchParams.get("destination");
  // From-current-location links have no fixed origin. Do not route the
  // preceding stop to the activity title or to the end of this leg.
  return from || to ? { from: from ?? "", to: to ?? "" } : null;
}

export function placeQuery(name: string, area: string, city: string, mapUrl: string | null) {
  const point = mapPoint(mapUrl);
  if (point) return `${point.latitude},${point.longitude}`;
  const query = mapText(mapUrl);
  if (query && placeId(mapUrl, query)) return query;
  const base = query.toLowerCase().includes(name.toLowerCase()) && query.length > name.length ? query : [name, area].filter(Boolean).join(" ");
  return !city || base.toLowerCase().includes(city.toLowerCase()) ? base : base + " " + city;
}
