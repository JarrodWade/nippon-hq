import { describe, expect, it } from "vitest";
import type { WeatherResponse } from "../src/lib/contract";
import { formatWeatherSummary } from "../src/lib/weather/summary";

const typical = {
  monthLabel: "May",
  highC: 18,
  lowC: 8,
  precipitationMm: 90,
  snowfallCm: 0,
  fromYear: 2016,
  toYear: 2025,
};

describe("weather summary", () => {
  it("says unavailable when no city has live data", () => {
    const data: WeatherResponse = {
      cities: [
        {
          cityId: "sapporo",
          city: "Sapporo",
          timeZone: "Asia/Tokyo",
          current: null,
          days: [],
          fetchedAt: null,
          isStale: false,
          typical,
        },
      ],
    };
    const text = formatWeatherSummary(data);
    expect(text).toContain("Sapporo:");
    expect(text).toContain("Live weather unavailable.");
    expect(text).toContain("May average");
    expect(text.split("\n")).toHaveLength(1);
  });

  it("includes stale state and fetch time", () => {
    const data: WeatherResponse = {
      cities: [
        {
          cityId: "tokyo",
          city: "Tokyo",
          timeZone: "Asia/Tokyo",
          current: {
            tempC: 12.3,
            weatherCode: 3,
            precipitationMm: 0,
            windKph: 8,
            isDay: true,
            observedAt: "2026-12-23T00:00:00.000Z",
          },
          days: [
            {
              date: "2026-12-23",
              weatherCode: 3,
              highC: 14,
              lowC: 5,
              precipitationChance: 10,
            },
          ],
          fetchedAt: "2026-12-23T00:00:00.000Z",
          isStale: true,
          typical,
        },
      ],
    };
    const text = formatWeatherSummary(data);
    expect(text).toContain("12.3°C now");
    expect(text).toContain("Today 5 to 14°C");
    expect(text).toContain("Stale:");
    expect(text).toContain("May average");
  });
});
