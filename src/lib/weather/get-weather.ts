import type { City, Coordinates, WeatherCity, WeatherResponse } from "@/lib/contract";
import { getTrip, listCities } from "@/lib/plan";
import { expireFreshForecastsForTests, loadForecast, resetForecastsForTests, type Forecast } from "./forecast";
import { roundCoordinate, type Fetch } from "./open-meteo";
import { loadTypical, resetTypicalForTests } from "./typical";

export function resetWeatherCachesForTests(): void {
  resetForecastsForTests();
  resetTypicalForTests();
}

export function expireFreshCacheForTests(): void {
  expireFreshForecastsForTests();
}

function reading(forecast: Forecast | null, timeZone: string): Omit<WeatherCity, "cityId" | "city" | "typical"> {
  return forecast ?? { timeZone, current: null, days: [], fetchedAt: null, isStale: false };
}

/** Time zones are free text on a city, and Open-Meteo rejects the whole request for a bad one. */
function askableZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return "auto";
  }
}

function tripMonth(trip: object): number | null {
  const month = "month" in trip ? trip.month : null;
  return typeof month === "number" && Number.isInteger(month) && month >= 1 && month <= 12 ? month : null;
}

function cityMonth(city: City, fallback: number | null): number | null {
  if (!city.startDate) return fallback;
  const month = Number(city.startDate.slice(5, 7));
  return Number.isInteger(month) && month >= 1 && month <= 12 ? month : fallback;
}

async function cityWeather(
  city: City,
  at: Coordinates,
  fallbackMonth: number | null,
  fetchImpl: Fetch,
): Promise<WeatherCity> {
  const timeZone = askableZone(city.timeZone);
  const month = cityMonth(city, fallbackMonth);
  const typicalPromise = month ? loadTypical(at, timeZone, month, fetchImpl) : Promise.resolve(null);
  const [forecast, typical] = await Promise.all([loadForecast(at, timeZone, fetchImpl), typicalPromise]);
  return {
    cityId: city.id,
    city: city.name,
    ...reading(forecast, city.timeZone),
    typical,
  };
}

/** Weather for every stop that has coordinates, in trip order. A city that fails comes back empty. */
export async function getTripWeather(fetchImpl: Fetch = fetch): Promise<WeatherResponse> {
  const [cities, trip] = await Promise.all([listCities(), getTrip()]);
  const fallbackMonth = tripMonth(trip);
  return {
    cities: await Promise.all(
      cities.flatMap((city) =>
        city.latitude === null || city.longitude === null
          ? []
          : [cityWeather(city, { latitude: city.latitude, longitude: city.longitude }, fallbackMonth, fetchImpl)],
      ),
    ),
  };
}

export async function getWeatherHere(at: Coordinates, fetchImpl: Fetch = fetch): Promise<WeatherCity> {
  const rounded = { latitude: roundCoordinate(at.latitude), longitude: roundCoordinate(at.longitude) };
  const forecast = await loadForecast(rounded, "auto", fetchImpl);
  return { cityId: null, city: "Where you are", ...reading(forecast, "UTC"), typical: null };
}
