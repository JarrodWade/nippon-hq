import { describe, expect, it } from "vitest";
import type { City, Flight, Train } from "../src/lib/contract";
import { flightHopQueries, flightMapsQuery, ideaMapsQuery, stationMapsQuery, stayMapsQuery, trainHopQueries } from "../src/lib/day-hops";
import { formatDurationMinutes } from "../src/lib/duration";
import { flightDurationMinutes, flightsOnDay } from "../src/lib/flight-display";
import { mapsDirUrl } from "../src/lib/hop";
import { trainDurationMinutes } from "../src/lib/train-display";

function city(partial: Partial<City> & Pick<City, "id" | "name">): City {
  return {
    region: "",
    latitude: null,
    longitude: null,
    timeZone: "Asia/Tokyo",
    startDate: null,
    endDate: null,
    dayCount: 1,
    notes: "",
    sortOrder: 0,
    isSample: false,
    updatedBy: null,
    ...partial,
  };
}

function train(partial: Partial<Train> & Pick<Train, "id" | "origin" | "destination">): Train {
  return {
    date: null,
    departTime: null,
    arriveTime: null,
    arriveDate: null,
    seat: "",
    trainName: "",
    trainNumber: "",
    car: "",
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers: "",
    updatedBy: null,
    ...partial,
  };
}

function flight(partial: Partial<Flight> & Pick<Flight, "id" | "fromPlace" | "toPlace">): Flight {
  return {
    airline: "",
    flightNumber: "",
    departAt: null,
    arriveAt: null,
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers: "",
    updatedBy: null,
    ...partial,
  };
}

describe("booked durations", () => {
  it("formats compact hour and minute labels", () => {
    expect(formatDurationMinutes(45)).toBe("45 min");
    expect(formatDurationMinutes(120)).toBe("2h");
    expect(formatDurationMinutes(155)).toBe("2h 35m");
  });

  it("computes a same-day train from saved clocks", () => {
    expect(
      trainDurationMinutes(
        train({
          id: "t1",
          origin: "Hakone",
          destination: "Kyoto",
          date: "2027-05-14",
          departTime: "10:12",
          arriveTime: "12:47",
        }),
      ),
    ).toBe(155);
  });

  it("computes an overnight train across the saved arrive date", () => {
    expect(
      trainDurationMinutes(
        train({
          id: "t2",
          origin: "Tokyo",
          destination: "Sapporo",
          date: "2027-05-20",
          departTime: "22:10",
          arriveTime: "06:05",
        }),
      ),
    ).toBe(475);
  });

  it("skips a train duration when a clock is missing", () => {
    expect(
      trainDurationMinutes(
        train({
          id: "t3",
          origin: "Tokyo",
          destination: "Kyoto",
          date: "2027-05-14",
          departTime: "10:12",
        }),
      ),
    ).toBeNull();
  });

  it("computes a domestic flight in Japan time", () => {
    expect(
      flightDurationMinutes(
        flight({
          id: "f1",
          fromPlace: "HND",
          toPlace: "CTS",
          departAt: "2027-05-12T08:00:00",
          arriveAt: "2027-05-12T09:35:00",
        }),
      ),
    ).toBe(95);
  });

  it("computes an international flight across airport time zones", () => {
    expect(
      flightDurationMinutes(
        flight({
          id: "f2",
          fromPlace: "PHX Phoenix",
          toPlace: "HND Tokyo",
          departAt: "2027-02-11T06:45:00",
          arriveAt: "2027-02-12T15:00:00",
        }),
      ),
    ).toBe(975);
  });
});

describe("flights on a city day", () => {
  it("shows an arrival flight on the destination city day", () => {
    const tokyo = city({ id: "t", name: "Tokyo", startDate: "2027-05-12", endDate: "2027-05-16", dayCount: 5 });
    const sapporo = city({ id: "s", name: "Sapporo", startDate: "2027-05-08", endDate: "2027-05-11", dayCount: 4 });
    const inbound = flight({
      id: "in",
      fromPlace: "PHX Phoenix",
      toPlace: "HND Tokyo",
      departAt: "2027-05-11T11:00:00",
      arriveAt: "2027-05-12T15:00:00",
    });
    expect(flightsOnDay([inbound], tokyo, "2027-05-12", [sapporo, tokyo]).map((row) => row.id)).toEqual(["in"]);
    expect(flightsOnDay([inbound], tokyo, "2027-05-13", [sapporo, tokyo])).toEqual([]);
  });
});

describe("maps queries", () => {
  it("reuses the same directions URL shape as same-day hops", () => {
    expect(mapsDirUrl("Hotel Tokyo", "Shibuya Tokyo")).toBe(
      "https://www.google.com/maps/dir/?api=1&origin=Hotel%20Tokyo&destination=Shibuya%20Tokyo&travelmode=transit",
    );
    expect(stayMapsQuery({ name: "Park Hotel" }, "Tokyo")).toBe("Park Hotel Tokyo");
    expect(ideaMapsQuery({ title: "Meiji Jingu", area: "Harajuku" }, "Tokyo")).toBe("Meiji Jingu Harajuku Tokyo");
    expect(stationMapsQuery("Kyoto")).toBe("Kyoto Station");
    expect(flightMapsQuery("HND")).toBe("Tokyo HND");
  });

  it("keeps arrival-day hops on the city you are in", () => {
    const tokyo = city({ id: "t", name: "Tokyo" });
    const kyoto = city({ id: "k", name: "Kyoto" });
    const ride = train({ id: "t1", origin: "Tokyo", destination: "Kyoto" });
    expect(trainHopQueries(ride, tokyo)).toEqual({ arrive: "Tokyo Station", leave: "Tokyo Station" });
    expect(trainHopQueries(ride, kyoto)).toEqual({ arrive: "Kyoto Station", leave: "Kyoto Station" });
    const inbound = flight({ id: "f1", fromPlace: "CTS Sapporo", toPlace: "HND Tokyo" });
    expect(flightHopQueries(inbound, tokyo)).toEqual({ arrive: "Tokyo HND", leave: "Tokyo HND" });
  });
});
