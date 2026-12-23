import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as createCityRoute } from "../src/app/api/cities/route";
import { GET as geocodeRoute } from "../src/app/api/geocode/route";
import { GET as weatherRoute } from "../src/app/api/weather/route";
import { POST as hereRoute } from "../src/app/api/weather/here/route";
import { weatherHereResponseSchema, weatherResponseSchema } from "../src/lib/contract";
import { calendarDateInZone } from "../src/lib/dates";
import { createCity, listCities } from "../src/lib/plan";
import { localTimeToUtcIso, loadForecast } from "../src/lib/weather/forecast";
import { geocode, resetGeocodeForTests } from "../src/lib/weather/geocode";
import { expireFreshCacheForTests, getTripWeather, resetWeatherCachesForTests } from "../src/lib/weather/get-weather";
import { loadTypical } from "../src/lib/weather/typical";
import { knownWeather } from "../src/lib/weather/summary";
import * as plan from "../src/lib/plan";
import { cookieFrom, mutateHeaders, readHeaders, TEST_PASSWORD } from "./helpers";

const joel = { name: "Joel", via: "app" as const };

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

function forecastBody(timeZone: string, offset: number, localTime: string) {
  const today = calendarDateInZone(timeZone);
  return {
    timezone: timeZone,
    utc_offset_seconds: offset,
    current: {
      time: localTime,
      temperature_2m: 12.3,
      weather_code: 3,
      precipitation: 0,
      wind_speed_10m: 8.2,
      is_day: 1,
    },
    daily: {
      time: Array.from({ length: 7 }, (_, i) => addDays(today, i)),
      weather_code: [3, 61, 0, 1, 2, 3, 45],
      temperature_2m_max: [14, 15, 16, 13, 12, 11, 10],
      temperature_2m_min: [5, 6, 7, 4, 3, 2, 1],
      precipitation_probability_max: [10, 80, null, 5, 20, 30, 40],
    },
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function archiveMonth(high: number, low: number, precipitation: number, snowfall: number) {
  const days = 28;
  return {
    daily_units: {
      temperature_2m_max: "°C",
      temperature_2m_min: "°C",
      precipitation_sum: "mm",
      snowfall_sum: "cm",
    },
    daily: {
      temperature_2m_max: Array.from({ length: days }, () => high),
      temperature_2m_min: Array.from({ length: days }, () => low),
      precipitation_sum: Array.from({ length: days }, () => precipitation),
      snowfall_sum: Array.from({ length: days }, () => snowfall),
    },
  };
}

function weatherFetch(options?: {
  failLatitude?: string;
  timeZone?: string;
  offset?: number;
  localTime?: string;
  archive?: unknown;
  hangArchive?: boolean;
}) {
  const timeZone = options?.timeZone ?? "Asia/Tokyo";
  const offset = options?.offset ?? 32400;
  const localTime = options?.localTime ?? `${calendarDateInZone(timeZone)}T09:00`;
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://archive-api.open-meteo.com/v1/archive")) {
      if (options?.hangArchive) {
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      if (options?.archive === "fail") return new Response("fail", { status: 500 });
      return jsonResponse(options?.archive ?? Array.from({ length: 10 }, () => archiveMonth(10, 2, 1, 0.5)));
    }
    if (url.startsWith("https://api.open-meteo.com/v1/forecast")) {
      if (options?.failLatitude && url.includes(`latitude=${options.failLatitude}`)) {
        return new Response("fail", { status: 500 });
      }
      return jsonResponse(forecastBody(timeZone, offset, localTime));
    }
    return new Response("unexpected", { status: 500 });
  });
}

async function unlockCookie(): Promise<string> {
  const response = await unlock(
    new Request("http://local/api/unlock", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ password: TEST_PASSWORD }),
    }),
  );
  expect(response.status).toBe(200);
  return cookieFrom(response);
}

beforeAll(() => {
  process.env.ADMIN_PASSWORD = TEST_PASSWORD;
  process.env.VITEST = "true";
  process.env.PGLITE_MEMORY = "1";
});

beforeEach(() => {
  resetWeatherCachesForTests();
  resetGeocodeForTests();
});

afterEach(() => {
  resetWeatherCachesForTests();
  resetGeocodeForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("timezone conversion", () => {
  it("converts a non-Tokyo local observation into UTC with the API offset", () => {
    expect(localTimeToUtcIso("2026-12-22T15:15", -36000)).toBe("2026-12-23T01:15:00.000Z");
  });

  it("stores Honolulu observations as UTC", async () => {
    const fetchImpl = weatherFetch({
      timeZone: "Pacific/Honolulu",
      offset: -36000,
      localTime: "2026-12-22T15:15",
    });
    const forecast = await loadForecast({ latitude: 21.31, longitude: -157.86 }, "Pacific/Honolulu", fetchImpl);
    expect(forecast?.timeZone).toBe("Pacific/Honolulu");
    expect(forecast?.current?.observedAt).toBe("2026-12-23T01:15:00.000Z");
  });
});

describe("trip weather", () => {
  it("keeps other cities when one forecast fails", async () => {
    await createCity({ name: "Weather A", latitude: 35.01, longitude: 135.01, timeZone: "Asia/Tokyo" }, joel);
    await createCity({ name: "Weather B", latitude: 34.02, longitude: 136.02, timeZone: "Asia/Tokyo" }, joel);
    const data = await getTripWeather(weatherFetch({ failLatitude: "34.02" }));
    const parsed = weatherResponseSchema.parse(data);
    const a = parsed.cities.find((city) => city.city === "Weather A");
    const b = parsed.cities.find((city) => city.city === "Weather B");
    expect(a?.current?.tempC).toBe(12.3);
    expect(b?.current).toBeNull();
    expect(b?.days).toEqual([]);
  });

  it("serves the last good forecast when a later fetch fails", async () => {
    await createCity(
      { name: "Stale City", latitude: 36.11, longitude: 137.11, timeZone: "Asia/Tokyo", startDate: "2027-05-01" },
      joel,
    );
    const fetchImpl = weatherFetch();
    const first = await getTripWeather(fetchImpl);
    expect(first.cities.find((city) => city.city === "Stale City")?.current?.tempC).toBe(12.3);

    expireFreshCacheForTests();
    const failing = weatherFetch();
    failing.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.open-meteo.com/v1/forecast") && url.includes("latitude=36.11")) {
        return new Response("fail", { status: 500 });
      }
      return weatherFetch()(input, init);
    });
    const second = await getTripWeather(failing);
    const stale = second.cities.find((city) => city.city === "Stale City");
    expect(stale?.isStale).toBe(true);
    expect(stale?.current?.tempC).toBe(12.3);
  });

  it("uses typical averages from a small archive fixture", async () => {
    const typical = await loadTypical(
      { latitude: 43.06, longitude: 141.35 },
      "Asia/Tokyo",
      5,
      weatherFetch({ archive: Array.from({ length: 10 }, () => archiveMonth(10, 2, 1, 0.5)) }),
    );
    expect(typical).toMatchObject({
      monthLabel: "May",
      highC: 10,
      lowC: 2,
      precipitationMm: 28,
      snowfallCm: 14,
    });
  });

  it("falls back to the trip month when a city has no start date", async () => {
    const city = (
      await createCity({ name: "Undated Stop", latitude: 41.77, longitude: 140.73, timeZone: "Asia/Tokyo" }, joel)
    ).value;
    expect(city.startDate).toBeNull();
    vi.spyOn(plan, "getTrip").mockResolvedValue({
      name: "Nippon",
      windowNote: "",
      month: 1,
    } as Awaited<ReturnType<typeof plan.getTrip>>);

    const data = await getTripWeather(weatherFetch());
    const undated = data.cities.find((entry) => entry.city === "Undated Stop");
    expect(undated?.typical?.monthLabel).toBe("January");
  });

  it("still returns the forecast when typical weather hangs", async () => {
    await createCity(
      { name: "Hang Typical", latitude: 35.55, longitude: 139.55, timeZone: "Asia/Tokyo", startDate: "2027-05-02" },
      joel,
    );
    const started = Date.now();
    const data = await getTripWeather(weatherFetch({ hangArchive: true }));
    const city = data.cities.find((entry) => entry.city === "Hang Typical");
    expect(city?.current?.tempC).toBe(12.3);
    expect(city?.typical).toBeNull();
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("weather routes", () => {
  it("returns 401 without a session", async () => {
    expect((await weatherRoute(new Request("http://local/api/weather"))).status).toBe(401);
    expect((await geocodeRoute(new Request("http://local/api/geocode?q=Sapporo"))).status).toBe(401);
    const here = await hereRoute(
      new Request("http://local/api/weather/here", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ latitude: 35.68, longitude: 139.69 }),
      }),
    );
    expect(here.status).toBe(401);
  });

  it("returns 403 for a cross-site POST", async () => {
    const cookie = await unlockCookie();
    const here = await hereRoute(
      new Request("http://local/api/weather/here", {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ latitude: 35.68, longitude: 139.69 }),
      }),
    );
    expect(here.status).toBe(403);
    const city = await createCityRoute(
      new Request("http://local/api/cities", {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ name: "Cross Site City" }),
      }),
    );
    expect(city.status).toBe(403);
  });

  it("does not leak coordinates from /api/weather/here", async () => {
    const cookie = await unlockCookie();
    const latitude = 12.345678;
    const longitude = -45.678912;
    const logs: string[] = [];
    const capture = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    vi.spyOn(console, "log").mockImplementation(capture);
    vi.spyOn(console, "info").mockImplementation(capture);
    vi.spyOn(console, "warn").mockImplementation(capture);
    vi.spyOn(console, "error").mockImplementation(capture);
    vi.stubGlobal(
      "fetch",
      weatherFetch({ timeZone: "Pacific/Honolulu", offset: -36000, localTime: "2026-12-22T15:15" }),
    );

    const response = await hereRoute(
      new Request("http://local/api/weather/here", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ latitude, longitude }),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const parsed = weatherHereResponseSchema.parse(body);
    expect(parsed.here.cityId).toBeNull();
    expect(parsed.here.city).toBe("Where you are");
    expect(parsed.here.timeZone).toBe("Pacific/Honolulu");
    const raw = JSON.stringify(body);
    for (const token of ["12.345678", "12.35", "-45.678912", "-45.68", "45.678912", "45.68"]) {
      expect(raw).not.toContain(token);
      expect(logs.join("\n")).not.toContain(token);
    }
  });
});

describe("geocode", () => {
  it("puts Japan matches first", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname === "https://geocoding-api.open-meteo.com/v1/search" || url.origin + url.pathname === "https://geocoding-api.open-meteo.com/v1/get").toBe(true);
      const japanOnly = url.searchParams.get("countryCode") === "JP";
      return jsonResponse({
        results: japanOnly
          ? [
              {
                id: 1,
                name: "Tokyo",
                latitude: 35.68,
                longitude: 139.69,
                timezone: "Asia/Tokyo",
                country_code: "JP",
                country: "Japan",
                admin1: "Tokyo",
                feature_code: "PPLC",
              },
            ]
          : [
              {
                id: 2,
                name: "Tokyo",
                latitude: -9.4,
                longitude: 147.2,
                timezone: "Pacific/Port_Moresby",
                country_code: "PG",
                country: "Papua New Guinea",
                admin1: "Central Province",
                feature_code: "PPL",
              },
              {
                id: 1,
                name: "Tokyo",
                latitude: 35.68,
                longitude: 139.69,
                timezone: "Asia/Tokyo",
                country_code: "JP",
                country: "Japan",
                admin1: "Tokyo",
                feature_code: "PPLC",
              },
            ],
      });
    });
    const results = await geocode("Tokyo", fetchImpl);
    expect(results[0]?.country).toBe("Japan");
    expect(results.some((result) => result.country === "Papua New Guinea")).toBe(true);
    expect(results.findIndex((result) => result.country === "Japan")).toBeLessThan(
      results.findIndex((result) => result.country === "Papua New Guinea"),
    );
  });
});

describe("city lookup", () => {
  it("creates the city when lookup fails", async () => {
    const cookie = await unlockCookie();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("fail", { status: 500 })),
    );
    const response = await createCityRoute(
      new Request("http://local/api/cities", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ name: "Lookup Fail Town" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.city.name).toBe("Lookup Fail Town");
    expect(body.city.latitude).toBeNull();
    expect((await listCities()).some((city) => city.name === "Lookup Fail Town")).toBe(true);
  });
});

describe("known weather", () => {
  it("never throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("fail", { status: 500 })),
    );
    await expect(knownWeather()).resolves.toEqual(expect.any(String));
  });
});
