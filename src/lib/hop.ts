import { BoundedMap } from "./weather/open-meteo";

const TIMEOUT_MS = 6_000;
const cache = new BoundedMap<Hop>(200);
let queue: Promise<void> = Promise.resolve();

function enqueue<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export type Hop = {
  minutes: number | null;
  km: number | null;
  mapsUrl: string;
};

type Point = { lat: number; lon: number };

export function mapsDirUrl(from: string, to: string, mode: "transit" | "driving" = "transit"): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${mode}`;
}

async function locate(query: string): Promise<Point | null> {
  const url =
    "https://nominatim.openstreetmap.org/search?" +
    new URLSearchParams({ q: query, format: "json", limit: "1", countrycodes: "jp" });
  const res = await fetch(url, {
    headers: { "user-agent": "NipponHQ/2 (trip companion)", accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as { lat?: string; lon?: string }[];
  const lat = Number(rows[0]?.lat);
  const lon = Number(rows[0]?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

/** Travel time between two Japan place names. Always returns a Maps directions link. */
export async function hopBetween(from: string, to: string): Promise<Hop> {
  const mapsUrl = mapsDirUrl(from, to);
  const key = `${from.trim().toLowerCase()}→${to.trim().toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const fallback = { minutes: null, km: null, mapsUrl };
  try {
    return await enqueue(async () => {
      const again = cache.get(key);
      if (again) return again;
      const start = await locate(from);
      const end = await locate(to);
      if (!start || !end) {
        cache.set(key, fallback);
        return fallback;
      }
      const routeUrl = `https://router.project-osrm.org/route/v1/driving/${start.lon},${start.lat};${end.lon},${end.lat}?overview=false`;
      const res = await fetch(routeUrl, {
        headers: { "user-agent": "NipponHQ/2 (trip companion)" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok) {
        cache.set(key, fallback);
        return fallback;
      }
      const body = (await res.json()) as { routes?: { duration?: number; distance?: number }[] };
      const route = body.routes?.[0];
      const hop = {
        minutes: typeof route?.duration === "number" ? Math.max(1, Math.round(route.duration / 60)) : null,
        km: typeof route?.distance === "number" ? Math.round((route.distance / 1000) * 10) / 10 : null,
        mapsUrl: route ? mapsDirUrl(from, to, "driving") : mapsUrl,
      };
      cache.set(key, hop);
      return hop;
    });
  } catch {
    return fallback;
  }
}

export function resetHopCacheForTests(): void {
  cache.clear();
}
