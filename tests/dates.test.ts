import { describe, expect, it } from "vitest";
import type { City, Flight } from "../src/lib/contract";
import { addDays, normalizeImportDate, tripDateContext } from "../src/lib/dates";
import { flightsOnDay as dayItemsFlightsOnDay } from "../src/lib/day-items";
import { matchTripDocument } from "../src/lib/document-match";
import { flightsOnDay as displayFlightsOnDay } from "../src/lib/flight-display";

const tokyo: City = {
  id: "city-tokyo",
  name: "Tokyo",
  region: "Tokyo",
  latitude: null,
  longitude: null,
  timeZone: "Asia/Tokyo",
  startDate: "2027-05-12",
  endDate: "2027-05-15",
  dayCount: 4,
  notes: "",
  sortOrder: 0,
  isSample: false,
  updatedBy: null,
};

const sapporo: City = {
  id: "city-sapporo",
  name: "Sapporo",
  region: "Hokkaido",
  latitude: null,
  longitude: null,
  timeZone: "Asia/Tokyo",
  startDate: "2027-05-16",
  endDate: "2027-05-19",
  dayCount: 4,
  notes: "",
  sortOrder: 1,
  isSample: false,
  updatedBy: null,
};

describe("date audit fixes", () => {
  it("adds days to Date values using the same UTC calendar day as date strings", () => {
    expect(addDays(new Date("2028-02-28T23:00:00Z"), 1)).toBe("2028-02-29");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("prefers future dates (with 30-day lookback) when no trip/city context exists", () => {
    const july = { now: new Date("2026-07-15T00:00:00Z") };
    expect(normalizeImportDate("Jan 5", july)).toBe("2027-01-05");
    expect(normalizeImportDate("Jun 20", july)).toBe("2026-06-20");
    expect(normalizeImportDate("Aug 10", july)).toBe("2026-08-10");
  });

  it("merges trip dates with city dates in tripDateContext", () => {
    const ctx = tripDateContext({
      tripStartDate: "2027-05-12",
      tripEndDate: "2027-05-15",
      cities: [{ startDate: "2027-05-10", endDate: "2027-05-22" }],
      tripMonth: 5,
      now: new Date("2026-12-25T00:00:00Z"),
    });
    expect(ctx.windowStart).toBe("2027-05-10");
    expect(ctx.windowEnd).toBe("2027-05-22");
  });

  it("parses numeric slash/dot and Japanese dates", () => {
    const ctx = tripDateContext({
      cities: [{ startDate: "2027-05-12", endDate: "2027-05-20" }],
      tripMonth: 5,
      now: new Date("2026-12-25T00:00:00Z"),
    });
    expect(normalizeImportDate("2026/05/12", ctx)).toBe("2026-05-12");
    expect(normalizeImportDate("2026.05.12", ctx)).toBe("2026-05-12");
    expect(normalizeImportDate("5/12", ctx)).toBe("2027-05-12");
    expect(normalizeImportDate("5月12日", ctx)).toBe("2027-05-12");
    expect(normalizeImportDate("2028年5月12日", ctx)).toBe("2028-05-12");
  });

  it("unifies flightsOnDay across flight-display and day-items", () => {
    expect(dayItemsFlightsOnDay).toBe(displayFlightsOnDay);
    const hop: Flight = {
      id: "f-cts",
      airline: "NH",
      flightNumber: "61",
      fromPlace: "HND",
      toPlace: "CTS",
      departAt: "2027-05-16T09:00",
      arriveAt: "10:35",
      confirmation: "",
      confirmationUrl: null,
      documents: [],
      notes: "",
      travelers: "",
      updatedBy: null,
    };
    expect(dayItemsFlightsOnDay([hop], sapporo, "2027-05-16", [tokyo, sapporo]).map((f) => f.id)).toEqual(["f-cts"]);
    expect(displayFlightsOnDay([hop], tokyo, "2027-05-16", [tokyo, sapporo]).map((f) => f.id)).toEqual(["f-cts"]);
  });

  it("matches non-ISO named and Japanese dates in matchTripDocument", () => {
    const trip = { cities: [tokyo, sapporo], stays: [], flights: [], ideas: [] };
    expect(matchTripDocument("Shinkansen voucher for May 12", trip)).toEqual({
      kind: "day",
      id: `${tokyo.id}:1`,
      label: "Tokyo Day 1",
    });
    expect(matchTripDocument("予約確認 5月13日", trip)).toEqual({
      kind: "day",
      id: `${tokyo.id}:2`,
      label: "Tokyo Day 2",
    });
  });
});
