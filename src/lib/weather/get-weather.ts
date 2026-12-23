import type { WeatherCity, WeatherResponse } from "@/lib/contract";
import { weatherResponseSchema } from "@/lib/contract";
import { WEATHER_CITIES } from "./cities";
import { fetchOpenMeteoForCity, type FetchedCityWeather } from "./fetch-open-meteo";
import { TYPICAL_BY_CITY } from "./typical";

const CACHE_MS = 30 * 60 * 1000;

type CitySnapshot = FetchedCityWeather;

const freshCache = new Map<string, { at: number; data: CitySnapshot }>();
const lastGood = new Map<string, CitySnapshot>();

export function resetWeatherCachesForTests(): void {
  freshCache.clear();
  lastGood.clear();
}

/** Drop fresh TTL entries but keep last-good snapshots (failure-path tests). */
export function expireFreshCacheForTests(): void {
  freshCache.clear();
}

function emptyCity(name: WeatherCity["city"]): WeatherCity {
  return {
    city: name,
    current: null,
    days: [],
    fetchedAt: null,
    isStale: false,
    typical: TYPICAL_BY_CITY[name],
  };
}

async function loadCity(
  latitude: number,
  longitude: number,
  name: WeatherCity["city"],
  fetchImpl: typeof fetch,
): Promise<WeatherCity> {
  const key = name;
  const now = Date.now();
  const cached = freshCache.get(key);
  if (cached && now - cached.at < CACHE_MS) {
    const d = cached.data;
    return {
      city: name,
      current: d.current,
      days: d.days,
      fetchedAt: d.fetchedAt,
      isStale: false,
      typical: TYPICAL_BY_CITY[name],
    };
  }

  try {
    const data = await fetchOpenMeteoForCity(latitude, longitude, fetchImpl);
    freshCache.set(key, { at: now, data });
    lastGood.set(key, data);
    return {
      city: name,
      current: data.current,
      days: data.days,
      fetchedAt: data.fetchedAt,
      isStale: false,
      typical: TYPICAL_BY_CITY[name],
    };
  } catch {
    const stale = lastGood.get(key);
    if (stale) {
      return {
        city: name,
        current: stale.current,
        days: stale.days,
        fetchedAt: stale.fetchedAt,
        isStale: true,
        typical: TYPICAL_BY_CITY[name],
      };
    }
    return emptyCity(name);
  }
}

export async function getWeather(fetchImpl: typeof fetch = fetch): Promise<WeatherResponse> {
  const cities: WeatherCity[] = [];
  for (const config of WEATHER_CITIES) {
    cities.push(await loadCity(config.latitude, config.longitude, config.name, fetchImpl));
  }
  const response = { cities };
  return weatherResponseSchema.parse(response);
}