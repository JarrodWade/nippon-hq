import { z } from "zod";
import type { WeatherTypical } from "@/lib/contract";
import { askOpenMeteo, BoundedMap, round1, roundCoordinate, within, type Fetch } from "./open-meteo";

const YEARS = 10;
const TIMEOUT_MS = 20_000;
/** How long a response waits for averages. A slower answer is still cached for the next request. */
const WAIT_MS = 3000;
const RETRY_MS = 10 * 60 * 1000;
/** The archive trails the present by about five days, so a year is not complete on January 1. */
const ARCHIVE_LAG_MS = 7 * 24 * 60 * 60 * 1000;

const dailySeries = z.array(z.number().nullable()).min(28);

const archiveSchema = z
  .array(
    z.object({
      daily_units: z.object({
        temperature_2m_max: z.literal("°C"),
        temperature_2m_min: z.literal("°C"),
        precipitation_sum: z.literal("mm"),
        snowfall_sum: z.literal("cm"),
      }),
      daily: z.object({
        temperature_2m_max: dailySeries,
        temperature_2m_min: dailySeries,
        precipitation_sum: dailySeries,
        snowfall_sum: dailySeries,
      }),
    }),
  )
  .length(YEARS);

const known = new BoundedMap<WeatherTypical>(200);
const failedAt = new BoundedMap<number>(200);
const pending = new Map<string, { startedAt: number; result: Promise<WeatherTypical | null> }>();

export function resetTypicalForTests(): void {
  known.clear();
  failedAt.clear();
  pending.clear();
}

const numbers = (values: (number | null)[]) => values.filter((value): value is number => value !== null);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => sum(values) / values.length;

async function fetchTypical(
  latitude: number,
  longitude: number,
  timeZone: string,
  month: number,
  toYear: number,
  fetchImpl: Fetch,
): Promise<WeatherTypical> {
  const fromYear = toYear - YEARS + 1;
  const years = Array.from({ length: YEARS }, (_, i) => fromYear + i);
  const mm = String(month).padStart(2, "0");
  // Open-Meteo weights a call as max(1, (variables/10) * max(1, days/14)) per location.
  // Ten month-long ranges cost 10 calls; one ten-year range costs about 104.
  const raw = await askOpenMeteo(
    "archive",
    {
      latitude: years.map(() => latitude).join(","),
      longitude: years.map(() => longitude).join(","),
      start_date: years.map((year) => `${year}-${mm}-01`).join(","),
      end_date: years.map((year) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)).join(","),
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum",
      timezone: timeZone,
    },
    { fetchImpl, timeoutMs: TIMEOUT_MS },
  );
  const months = archiveSchema.parse(raw).map((entry) => ({
    high: numbers(entry.daily.temperature_2m_max),
    low: numbers(entry.daily.temperature_2m_min),
    precipitation: numbers(entry.daily.precipitation_sum),
    snowfall: numbers(entry.daily.snowfall_sum),
  }));
  if (months.some((entry) => entry.high.length < 28 || entry.low.length < 28)) {
    throw new Error("Open-Meteo archive month was incomplete");
  }
  return {
    monthLabel: new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(
      Date.UTC(toYear, month - 1, 1),
    ),
    highC: round1(mean(months.flatMap((entry) => entry.high))),
    lowC: round1(mean(months.flatMap((entry) => entry.low))),
    precipitationMm: round1(mean(months.map((entry) => sum(entry.precipitation)))),
    snowfallCm: round1(mean(months.map((entry) => sum(entry.snowfall)))),
    fromYear,
    toYear,
  };
}

/** Averages for `month` (1-12) over the last ten complete years. Never throws. */
export async function loadTypical(
  coordinates: { latitude: number; longitude: number },
  timeZone: string,
  month: number,
  fetchImpl: Fetch,
): Promise<WeatherTypical | null> {
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const latitude = roundCoordinate(coordinates.latitude);
  const longitude = roundCoordinate(coordinates.longitude);
  const now = Date.now();
  const toYear = new Date(now - ARCHIVE_LAG_MS).getUTCFullYear() - 1;
  const key = `${latitude},${longitude},${timeZone},${month},${toYear}`;
  const hit = known.get(key);
  if (hit) return hit;
  if (now - (failedAt.get(key) ?? 0) < RETRY_MS) return null;

  let load = pending.get(key);
  if (!load) {
    const result = fetchTypical(latitude, longitude, timeZone, month, toYear, fetchImpl)
      .then((typical) => {
        known.set(key, typical);
        return typical;
      })
      .catch(() => {
        failedAt.set(key, Date.now());
        return null;
      })
      .finally(() => pending.delete(key));
    load = { startedAt: now, result };
    pending.set(key, load);
  }
  return within(load.result, Math.max(0, load.startedAt + WAIT_MS - now));
}
