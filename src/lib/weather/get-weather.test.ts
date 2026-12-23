import { afterEach, describe, expect, it, vi } from "vitest";
import { weatherResponseSchema } from "@/lib/contract";
import {
  expireFreshCacheForTests,
  getWeather,
  resetWeatherCachesForTests,
} from "./get-weather";

const forecastBody = {
  current: {
    time: "2026-12-23T09:00",
    temperature_2m: 12.3,
    weather_code: 3,
    precipitation: 0,
    wind_speed_10m: 8.2,
    is_day: 1,
  },
  daily: {
    time: ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"],
    weather_code: [3, 61, 0, 1, 2, 3, 45],
    temperature_2m_max: [14, 15, 16, 13, 12, 11, 10],
    temperature_2m_min: [5, 6, 7, 4, 3, 2, 1],
    precipitation_probability_max: [10, 80, null, 5, 20, 30, 40],
  },
};

function okForecast() {
  return new Response(JSON.stringify(forecastBody), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  resetWeatherCachesForTests();
  vi.unstubAllGlobals();
});

describe("getWeather", () => {
  it("returns empty live data when fetch fails and no cache", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("fail", { status: 500 })),
    );
    const data = await getWeather(globalThis.fetch);
    const parsed = weatherResponseSchema.parse(data);
    expect(parsed.cities).toHaveLength(3);
    expect(parsed.cities.map((c) => c.city)).toEqual(["Tokyo", "Kyoto", "Osaka"]);
    for (const city of parsed.cities) {
      expect(city.current).toBeNull();
      expect(city.days).toEqual([]);
      expect(city.fetchedAt).toBeNull();
      expect(city.isStale).toBe(false);
      expect(city.typical).toHaveLength(2);
    }
  });

  it("serves stale cache when fetch fails after a success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okForecast())
      .mockResolvedValueOnce(okForecast())
      .mockResolvedValueOnce(okForecast())
      .mockResolvedValueOnce(new Response("fail", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await getWeather(globalThis.fetch);
    expect(first.cities[0]?.current?.tempC).toBe(12.3);

    expireFreshCacheForTests();
    const second = await getWeather(globalThis.fetch);
    expect(second.cities[0]?.isStale).toBe(true);
    expect(second.cities[0]?.current?.tempC).toBe(12.3);
    expect(second.cities[0]?.fetchedAt).toBe("2026-12-23T09:00:00+09:00");
  });

  it("keeps other cities when one forecast fails", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        n += 1;
        if (n === 2) return new Response("fail", { status: 500 });
        return okForecast();
      }),
    );
    const data = await getWeather(globalThis.fetch);
    expect(data.cities[0]?.current).not.toBeNull();
    expect(data.cities[1]?.current).toBeNull();
    expect(data.cities[2]?.current).not.toBeNull();
  });
});