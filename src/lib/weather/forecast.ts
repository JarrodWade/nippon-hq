import { z } from "zod";
import type { WeatherCity } from "@/lib/contract";
import { calendarDateInZone } from "@/lib/dates";
import { askOpenMeteo, BoundedMap, round1, roundCoordinate, type Fetch } from "./open-meteo";

const FRESH_MS = 30 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 6000;

const forecastSchema = z.object({
  timezone: z.string(),
  utc_offset_seconds: z.number(),
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
    weather_code: z.number().int(),
    precipitation: z.number(),
    wind_speed_10m: z.number(),
    is_day: z.number(),
  }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number().int().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()),
  }),
});

type Snapshot = Pick<WeatherCity, "timeZone" | "current" | "days" | "fetchedAt">;
export type Forecast = Snapshot & { isStale: boolean };

const snapshots = new BoundedMap<{ at: number; data: Snapshot }>(200);
const pending = new Map<string, Promise<Snapshot>>();

export function resetForecastsForTests(): void {
  snapshots.clear();
  pending.clear();
}

export function forecastCacheSizeForTests(): number {
  return snapshots.size;
}

/** Keep last-good snapshots, but make the next request treat them as past the 30-minute window. */
export function expireFreshForecastsForTests(): void {
  snapshots.forEach((entry) => {
    entry.at = Date.now() - FRESH_MS - 1;
  });
}

/** Open-Meteo writes local wall time with no offset, and gives the offset separately. */
export function localTimeToUtcIso(local: string, utcOffsetSeconds: number): string {
  return new Date(Date.parse(`${local}Z`) - utcOffsetSeconds * 1000).toISOString();
}

async function fetchForecast(latitude: number, longitude: number, timeZone: string, fetchImpl: Fetch): Promise<Snapshot> {
  const body = forecastSchema.parse(
    await askOpenMeteo(
      "forecast",
      {
        latitude: String(latitude),
        longitude: String(longitude),
        current: "temperature_2m,weather_code,precipitation,wind_speed_10m,is_day",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        timezone: timeZone,
        forecast_days: "7",
        wind_speed_unit: "kmh",
      },
      { fetchImpl, timeoutMs: TIMEOUT_MS },
    ),
  );
  const { current, daily } = body;
  return {
    timeZone: body.timezone,
    current: {
      tempC: round1(current.temperature_2m),
      weatherCode: current.weather_code,
      precipitationMm: round1(current.precipitation),
      windKph: round1(current.wind_speed_10m),
      isDay: current.is_day === 1,
      observedAt: localTimeToUtcIso(current.time, body.utc_offset_seconds),
    },
    days: daily.time.flatMap((date, i) => {
      const weatherCode = daily.weather_code[i];
      const high = daily.temperature_2m_max[i];
      const low = daily.temperature_2m_min[i];
      if (weatherCode == null || high == null || low == null) return [];
      return [
        {
          date,
          weatherCode,
          highC: round1(high),
          lowC: round1(low),
          precipitationChance: daily.precipitation_probability_max[i] ?? null,
        },
      ];
    }),
    fetchedAt: new Date().toISOString(),
  };
}

/** A snapshot can outlive midnight, and callers read the first day as today. */
function present(data: Snapshot, isStale: boolean): Forecast {
  const today = calendarDateInZone(data.timeZone);
  return { ...data, days: data.days.filter((day) => day.date >= today), isStale };
}

/** Null when there is neither a live answer nor one from the last day. `timeZone` may be "auto". */
export async function loadForecast(
  coordinates: { latitude: number; longitude: number },
  timeZone: string,
  fetchImpl: Fetch,
): Promise<Forecast | null> {
  const latitude = roundCoordinate(coordinates.latitude);
  const longitude = roundCoordinate(coordinates.longitude);
  const key = `${latitude},${longitude},${timeZone}`;
  const kept = snapshots.get(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return present(kept.data, false);

  let request = pending.get(key);
  if (!request) {
    request = fetchForecast(latitude, longitude, timeZone, fetchImpl)
      .then((data) => {
        snapshots.set(key, { at: Date.now(), data });
        return data;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
  }
  try {
    return present(await request, false);
  } catch {
    return kept && Date.now() - kept.at < STALE_MS ? present(kept.data, true) : null;
  }
}
