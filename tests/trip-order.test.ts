import { describe, expect, it } from "vitest";
import type { TripCardSummary } from "@/lib/trips";
import { sortActiveTrips, sortPastTrips } from "@/components/trip-order";

function makeTrip(overrides: Partial<TripCardSummary> & { id: string; name: string }): TripCardSummary {
  return {
    windowNote: "",
    month: null,
    startDate: null,
    endDate: null,
    role: "owner",
    ...overrides,
  };
}

describe("trip-order", () => {
  it("puts sooner upcoming trips first (Japan February before Nippon V3 May)", () => {
    const trips = [
      makeTrip({ id: "v3", name: "Nippon V3", startDate: "2027-05-12", endDate: "2027-05-26", month: 5 }),
      makeTrip({ id: "feb", name: "Japan February", startDate: "2027-02-11", endDate: "2027-02-21", month: 2 }),
    ];

    const sorted = sortActiveTrips(trips, "2026-12-26");
    expect(sorted.map((t) => t.id)).toEqual(["feb", "v3"]);
  });

  it("prioritizes ongoing trips before upcoming trips, ordered by soonest end date", () => {
    const trips = [
      makeTrip({ id: "upcoming", name: "Upcoming", startDate: "2027-01-10", endDate: "2027-01-20" }),
      makeTrip({ id: "ongoing-later", name: "Ongoing later", startDate: "2026-12-20", endDate: "2027-01-05" }),
      makeTrip({ id: "ongoing-sooner", name: "Ongoing sooner", startDate: "2026-12-22", endDate: "2026-12-28" }),
    ];

    const sorted = sortActiveTrips(trips, "2026-12-26");
    expect(sorted.map((t) => t.id)).toEqual(["ongoing-sooner", "ongoing-later", "upcoming"]);
  });

  it("orders undated trips with months wrapping across the year boundary, then completely undated", () => {
    const trips = [
      makeTrip({ id: "none-1", name: "No dates 1" }),
      makeTrip({ id: "oct", name: "October", month: 10 }),
      makeTrip({ id: "feb", name: "February", month: 2 }),
      makeTrip({ id: "dec", name: "December", month: 12 }),
      makeTrip({ id: "dated", name: "Dated", startDate: "2027-08-01", endDate: "2027-08-09" }),
      makeTrip({ id: "none-2", name: "No dates 2" }),
    ];

    const sorted = sortActiveTrips(trips, "2026-12-26");
    expect(sorted.map((t) => t.id)).toEqual(["dated", "dec", "feb", "oct", "none-1", "none-2"]);
  });

  it("orders past trips most recently ended first", () => {
    const trips = [
      makeTrip({ id: "old", name: "Old", startDate: "2025-03-01", endDate: "2025-03-10" }),
      makeTrip({ id: "recent", name: "Recent", startDate: "2026-10-01", endDate: "2026-10-14" }),
      makeTrip({ id: "mid", name: "Mid", startDate: "2026-04-02", endDate: "2026-04-12" }),
    ];

    const sorted = sortPastTrips(trips);
    expect(sorted.map((t) => t.id)).toEqual(["recent", "mid", "old"]);
  });
});
