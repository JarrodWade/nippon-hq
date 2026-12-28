import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as geocodeRoute } from "../src/app/api/geocode/route";
import { GET as weatherRoute, POST as batch } from "../src/app/api/weather/route";
import { POST as hereRoute } from "../src/app/api/weather/here/route";
import { weatherResponseSchema } from "../src/lib/contract";
import { calendarDateInZone } from "../src/lib/dates";
import { createCity } from "../src/lib/plan";
import { resetGeocodeForTests } from "../src/lib/weather/geocode";
import { getTripWeather, resetWeatherCachesForTests } from "../src/lib/weather/get-weather";
import { mutateHeaders, openTestSession, TEST_PASSWORD } from "./helpers";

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

function weatherFetch(options?: { failLatitude?: string }) {
  const timeZone = "Asia/Tokyo";
  const offset = 32400;
  const localTime = `${calendarDateInZone(timeZone)}T09:00`;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://archive-api.open-meteo.com/v1/archive")) {
      return jsonResponse(Array.from({ length: 10 }, () => archiveMonth(10, 2, 1, 0.5)));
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

describe("trip weather", () => {
  it("requests only the selected stop for a city-specific chat question", async () => {
    const { value } = await createCity({ name: "Target", latitude: 35.03, longitude: 135.01, timeZone: "Asia/Tokyo" }, joel);
    await createCity({ name: "Other", latitude: 34.04, longitude: 136.02, timeZone: "Asia/Tokyo" }, joel);
    const fetcher = weatherFetch();
    const data = await getTripWeather(fetcher, value.id);
    expect(data.cities.map(city => city.cityId)).toEqual([value.id]);
    expect(fetcher).toHaveBeenCalled();
    for (const [url] of fetcher.mock.calls) expect(String(url)).toContain("latitude=35.03");
  });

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
});

describe("weather routes", () => {
  it("accepts only scoped saved stops, bounds history and never forwards names or unknown stops", async () => {
    const cookie = await openTestSession();
    const { value } = await createCity({ name:"Private place", latitude:35.0123, longitude:135.003, timeZone:"Asia/Tokyo" }, joel);
    const fetcher = weatherFetch();
    vi.stubGlobal("fetch", fetcher);
    const request = (body: unknown, headers = mutateHeaders(cookie)) => batch(new Request("http://local/api/weather", {
      method:"POST", headers, body: JSON.stringify(body),
    }));
    const valid = [{ id:value.id, months:[4,5] }];
    expect((await request(valid, mutateHeaders())).status).toBe(401);
    expect((await request(valid, mutateHeaders(cookie,"not-my-trip"))).status).toBe(404);
    expect((await request(valid, {...mutateHeaders(cookie),"sec-fetch-site":"cross-site"})).status).toBe(403);
    expect((await request([{...valid[0], latitude:50}])).status).toBe(400);
    expect((await request([{id:value.id,months:[4,5,6]}])).status).toBe(400);
    expect((await request([{id:"other-trip-city",months:[]}])).status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
    const response = await request(valid);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private");
    const body = weatherResponseSchema.parse(await response.json());
    expect(body.cities.map(c=>c.cityId)).toEqual([value.id]);
    expect(body.cities[0].averages?.map(a=>a.monthLabel)).toEqual(["April","May"]);
    expect(body.cities[0].days[1].precipitationChance).toBe(80);
    await request(valid);
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [url] of fetcher.mock.calls) {
      expect(String(url)).not.toContain(value.id);
      expect(String(url)).not.toContain("Private");
      expect(String(url)).not.toContain("35.0123");
    }
  });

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
});
