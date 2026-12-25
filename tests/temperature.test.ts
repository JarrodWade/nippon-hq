import { describe, expect, it } from "vitest";
import { celsiusToFahrenheit, formatTemp, parseTemperatureUnit } from "../src/lib/temperature";

describe("temperature units", () => {
  it("keeps Celsius as the stored weather unit and converts only for display", () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(formatTemp(8)).toBe("8°");
    expect(formatTemp(8, "c")).toBe("8°");
    expect(formatTemp(8, "f")).toBe("46°");
    expect(formatTemp(6, "f")).toBe("43°");
  });

  it("defaults unknown profile values to Celsius", () => {
    expect(parseTemperatureUnit("f")).toBe("f");
    expect(parseTemperatureUnit("c")).toBe("c");
    expect(parseTemperatureUnit("kelvin")).toBe("c");
    expect(parseTemperatureUnit(undefined)).toBe("c");
  });
});
