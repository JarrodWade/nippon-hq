import { describe, expect, it } from "vitest";
import { formatWeatherSummary } from "../src/lib/store";
import type { WeatherResponse } from "../src/lib/contract";

const typical = [
  { month: "May" as const, highC: 23, lowC: 14, rainfallMm: 120, fromYear: 2014, toYear: 2023 },
  { month: "July" as const, highC: 30, lowC: 23, rainfallMm: 190, fromYear: 2014, toYear: 2023 },
];

describe("weather summary", () => {
  it("says unavailable when no city has live data", () => {
    const data: WeatherResponse = {
      cities: ["Tokyo", "Kyoto", "Osaka"].map((city) => ({
        city: city as "Tokyo" | "Kyoto" | "Osaka",
        current: null,
        days: [],
        fetchedAt: null,
        isStale: false,
        typical,
      })),
    };
    expect(formatWeatherSummary(data)).toBe("Weather unavailable");
  });

  it("includes stale state and fetch time", () => {
    const data: WeatherResponse = {
      cities: [
        {
          city: "Tokyo",
          current: {
            tempC: 12.3,
            weatherCode: 3,
            precipitationMm: 0,
            windKph: 8,
            isDay: true,
            observedAt: "2026-12-23T09:00:00+09:00",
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
          fetchedAt: "2026-12-23T09:00:00+09:00",
          isStale: true,
          typical,
        },
      ],
    };
    expect(formatWeatherSummary(data)).toContain("Stale, last fetched 2026-12-23T09:00:00+09:00");
  });
});
