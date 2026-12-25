import { describe, expect, it } from "vitest";
import type { WeatherCity } from "../src/lib/contract";
import { dayForecastLabel, weatherDays } from "../src/components/CityWeather";

const sample: WeatherCity = {
  cityId: "tokyo",
  city: "Tokyo",
  timeZone: "Asia/Tokyo",
  current: {
    tempC: 6,
    weatherCode: 61,
    precipitationMm: 1,
    windKph: 8,
    isDay: true,
    observedAt: "2026-12-25T00:00:00.000Z",
  },
  days: [
    { date: "2026-12-25", weatherCode: 61, highC: 8, lowC: 4, precipitationChance: 80 },
    { date: "2026-12-26", weatherCode: 3, highC: 7, lowC: 2, precipitationChance: 20 },
  ],
  fetchedAt: "2026-12-25T00:00:00.000Z",
  isStale: false,
  typical: {
    monthLabel: "April",
    highC: 18,
    lowC: 10,
    precipitationMm: 120,
    snowfallCm: 0,
    fromYear: 2016,
    toYear: 2025,
  },
};

describe("weather UI helpers", () => {
  it("treats a missing days array as empty instead of throwing", () => {
    const broken = { ...sample, days: undefined } as unknown as WeatherCity;
    expect(weatherDays(broken)).toEqual([]);
    expect(dayForecastLabel(broken, "2027-04-01")).toBe("Typical April: 18°/10°");
    expect(dayForecastLabel(broken, null)).toBe("Typical April: 18°/10°");
  });

  it("still labels a matching forecast day", () => {
    expect(dayForecastLabel(sample, "2026-12-25")).toBe("Rain · 8°/4°");
    expect(dayForecastLabel(sample, "2027-04-01")).toBe("Typical April: 18°/10°");
  });

  it("converts day labels to Fahrenheit without changing the stored Celsius values", () => {
    expect(dayForecastLabel(sample, "2026-12-25", "f")).toBe("Rain · 46°/39°");
    expect(dayForecastLabel(sample, "2027-04-01", "f")).toBe("Typical April: 64°/50°");
    expect(sample.days[0]?.highC).toBe(8);
  });
});

