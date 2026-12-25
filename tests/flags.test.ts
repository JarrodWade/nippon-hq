import { describe, expect, it } from "vitest";
import { countryCodeToFlag, flagForAirportPlace, flagForCityName, tripFlags } from "../src/lib/flags";

describe("country flags", () => {
  it("converts valid ISO-2 country codes to flag emoji", () => {
    expect(countryCodeToFlag("JP")).toBe("🇯🇵");
    expect(countryCodeToFlag("us")).toBe("🇺🇸");
    expect(countryCodeToFlag("GB")).toBe("🇬🇧");
    expect(countryCodeToFlag("")).toBeNull();
    expect(countryCodeToFlag("JPN")).toBeNull();
    expect(countryCodeToFlag(null)).toBeNull();
  });

  it("resolves flags for airport places and codes", () => {
    expect(flagForAirportPlace("HND")).toBe("🇯🇵");
    expect(flagForAirportPlace("CTS Sapporo")).toBe("🇯🇵");
    expect(flagForAirportPlace("SFO")).toBe("🇺🇸");
    expect(flagForAirportPlace("San Francisco (SFO)")).toBe("🇺🇸");
    expect(flagForAirportPlace("London")).toBe("🇬🇧");
  });

  it("resolves city and trip flags with Japan default", () => {
    expect(flagForCityName("Tokyo")).toBe("🇯🇵");
    expect(flagForCityName("Seoul")).toBe("🇰🇷");
    expect(tripFlags(["Tokyo", "Sapporo", "Kyoto"])).toEqual(["🇯🇵"]);
    expect(tripFlags(["Seoul", "Tokyo"])).toEqual(["🇰🇷", "🇯🇵"]);
    expect(tripFlags([])).toEqual(["🇯🇵"]);
  });
});
