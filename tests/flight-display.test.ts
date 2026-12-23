import { describe, expect, it } from "vitest";
import {
  flightRouteTitle,
  joinFlightPlace,
  joinFlightWhen,
  parseFlightPlace,
  parseFlightWhen,
} from "../src/lib/flight-display";

describe("parseFlightPlace", () => {
  it("splits a leading airport code from the city", () => {
    expect(parseFlightPlace("PHX Phoenix")).toEqual({ code: "PHX", city: "Phoenix" });
    expect(parseFlightPlace("LAX Los Angeles")).toEqual({ code: "LAX", city: "Los Angeles" });
  });

  it("fills the city for a bare airport code", () => {
    expect(parseFlightPlace("HND")).toEqual({ code: "HND", city: "Tokyo" });
    expect(parseFlightPlace("nrt")).toEqual({ code: "NRT", city: "Tokyo" });
  });

  it("keeps a city-only value", () => {
    expect(parseFlightPlace("Hakone")).toEqual({ code: "", city: "Hakone" });
  });
});

describe("joinFlightPlace", () => {
  it("saves code and city together", () => {
    expect(joinFlightPlace("phx", "Phoenix")).toBe("PHX Phoenix");
    expect(joinFlightPlace("HND", "")).toBe("HND");
  });
});

describe("parseFlightWhen", () => {
  it("reads an ISO timestamp into a date and a 12-hour time", () => {
    expect(parseFlightWhen("2027-02-11T06:45:00")).toEqual({
      date: "2027-02-11",
      time: "06:45",
      dateLabel: "Feb 11, 2027",
      timeLabel: "6:45 AM",
    });
  });

  it("reads a bare clock time", () => {
    expect(parseFlightWhen("09:30")).toMatchObject({
      date: "",
      time: "09:30",
      timeLabel: "9:30 AM",
    });
  });
});

describe("joinFlightWhen", () => {
  it("joins date and time for storage", () => {
    expect(joinFlightWhen("2027-02-11", "06:45")).toBe("2027-02-11T06:45:00");
    expect(joinFlightWhen("", "09:30")).toBe("09:30");
  });
});

describe("flightRouteTitle", () => {
  it("prefers city names", () => {
    expect(flightRouteTitle("PHX Phoenix", "LAX Los Angeles")).toBe("Phoenix to Los Angeles");
    expect(flightRouteTitle("HND", "CTS")).toBe("Tokyo to Sapporo");
  });
});
