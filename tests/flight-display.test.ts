import { describe, expect, it } from "vitest";
import type { Flight, Train } from "../src/lib/contract";
import {
  compareFlightsByDeparture,
  flightRouteTitle,
  joinFlightPlace,
  joinFlightWhen,
  parseFlightPlace,
  parseFlightWhen,
  sameFlightBooking,
  selectNextTransit,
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

  it("reads United-style city strings without treating Los or San as airport codes", () => {
    expect(parseFlightPlace("Phoenix, AZ, US  (PHX)")).toEqual({ code: "PHX", city: "Phoenix" });
    expect(parseFlightPlace("Los Angeles, CA, US  (LAX)")).toEqual({ code: "LAX", city: "Los Angeles" });
    expect(parseFlightPlace("San Francisco, CA, US  (SFO)")).toEqual({ code: "SFO", city: "San Francisco" });
    expect(parseFlightPlace("Tokyo, JP  (HND)")).toEqual({ code: "HND", city: "Tokyo" });
    expect(parseFlightPlace("Tokyo, JP  (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
  });

  it("looks up confirmation codes on the real airport list and fills the city from that list", () => {
    expect(parseFlightPlace("Los Angeles, CA, US (LAX)")).toEqual({ code: "LAX", city: "Los Angeles" });
    expect(parseFlightPlace("San Francisco, CA, US (SFO)")).toEqual({ code: "SFO", city: "San Francisco" });
    expect(parseFlightPlace("Phoenix, AZ, US (PHX)")).toEqual({ code: "PHX", city: "Phoenix" });
    expect(parseFlightPlace("Tokyo, JP (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
    expect(parseFlightPlace("Tokyo, JP (HND)")).toEqual({ code: "HND", city: "Tokyo" });
    expect(parseFlightPlace("Narita (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
  });

  it("does not invent a code from a city name when no confirmation code is saved", () => {
    expect(parseFlightPlace("Los Angeles, CA, US")).toEqual({ code: "", city: "Los Angeles, CA, US" });
    expect(parseFlightPlace("San Francisco, CA, US")).toEqual({ code: "", city: "San Francisco, CA, US" });
    expect(parseFlightPlace("San Diego")).toEqual({ code: "", city: "San Diego" });
    expect(parseFlightPlace("Tokyo, JP")).toEqual({ code: "", city: "Tokyo, JP" });
    expect(parseFlightPlace("SAN Francisco")).toEqual({ code: "", city: "SAN Francisco" });
    expect(parseFlightPlace("LOS Angeles, CA, US")).toEqual({ code: "", city: "LOS Angeles, CA, US" });
  });

  it("never shows a code that is not on the real airport list", () => {
    expect(parseFlightPlace("Los Angeles, CA, US (XXX)")).toEqual({ code: "", city: "Los Angeles, CA, US" });
    expect(parseFlightPlace("XXX")).toEqual({ code: "", city: "XXX" });
    expect(parseFlightPlace("QQQ Nowhere")).toEqual({ code: "", city: "QQQ Nowhere" });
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
    expect(flightRouteTitle("Phoenix, AZ, US (PHX)", "Los Angeles, CA, US (LAX)")).toBe("Phoenix to Los Angeles");
    expect(flightRouteTitle("San Francisco, CA, US (SFO)", "Phoenix, AZ, US (PHX)")).toBe("San Francisco to Phoenix");
  });
});

describe("compareFlightsByDeparture", () => {
  it("orders flights by departure date and time", () => {
    const flights = [
      { id: "sfo-phx", departAt: "2027-02-23T18:52:00", fromPlace: "San Francisco, CA, US (SFO)" },
      { id: "hnd-sfo", departAt: "2027-02-23T22:55:00", fromPlace: "Tokyo, JP (HND)" },
      { id: "out", departAt: "2027-02-11T06:45:00", fromPlace: "Phoenix, AZ, US (PHX)" },
      { id: "connect", departAt: "2027-02-11T11:30:00", fromPlace: "Los Angeles, CA, US (LAX)" },
    ];
    expect([...flights].sort(compareFlightsByDeparture).map((flight) => flight.id)).toEqual([
      "out",
      "connect",
      "hnd-sfo",
      "sfo-phx",
    ]);
  });
});

describe("sameFlightBooking", () => {
  it("treats the same flight number and date as one booking", () => {
    expect(
      sameFlightBooking(
        {
          flightNumber: "2096",
          fromPlace: "PHX Phoenix",
          toPlace: "LAX Los Angeles",
          departAt: "2027-02-11T06:45:00",
          confirmation: "HX3780",
        },
        {
          flightNumber: "UA 2096",
          fromPlace: "Phoenix, AZ, US (PHX)",
          toPlace: "Los Angeles, CA, US (LAX)",
          departAt: "2027-02-11T06:45:00",
          confirmation: "HX3780",
        },
      ),
    ).toBe(true);
  });
});

describe("selectNextTransit", () => {
  const mkFlight = (partial: Partial<Flight> & Pick<Flight, "id" | "fromPlace" | "toPlace">): Flight => ({
    airline: "United Airlines",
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
  });

  const japanFebFlights: Flight[] = [
    mkFlight({ id: "ua7945", flightNumber: "UA7945", fromPlace: "LAX Los Angeles", toPlace: "NRT Tokyo", departAt: "2027-02-11T11:30:00", arriveAt: "2027-02-12T16:30:00", confirmation: "HX3780" }),
    mkFlight({ id: "ua2096", flightNumber: "UA2096", fromPlace: "PHX Phoenix", toPlace: "LAX Los Angeles", departAt: "2027-02-11T06:45:00", arriveAt: "2027-02-11T07:21:00", confirmation: "HX3780" }),
    mkFlight({ id: "nh63", airline: "ANA", flightNumber: "NH63", fromPlace: "HND Tokyo", toPlace: "CTS Sapporo", departAt: "2027-02-18T12:00:00", arriveAt: "2027-02-18T13:35:00", confirmation: "ICV7BP" }),
    mkFlight({ id: "nh60", airline: "ANA", flightNumber: "NH60", fromPlace: "CTS Sapporo", toPlace: "HND Tokyo", departAt: "2027-02-21T11:30:00", arriveAt: "2027-02-21T13:10:00", confirmation: "ICV7BP" }),
    mkFlight({ id: "ua2019", flightNumber: "UA2019", fromPlace: "SFO San Francisco", toPlace: "PHX Phoenix", departAt: "2027-02-23T18:52:00", arriveAt: "2027-02-23T21:58:00", confirmation: "HX3780" }),
    mkFlight({ id: "ua7939", flightNumber: "UA7939", fromPlace: "HND Tokyo", toPlace: "SFO San Francisco", departAt: "2027-02-23T22:55:00", arriveAt: "2027-02-23T15:25:00", confirmation: "HX3780" }),
  ];

  it("picks PHX-LAX before the trip regardless of order or selected city, with LAX-NRT as connecting leg", () => {
    const selected = selectNextTransit({ flights: japanFebFlights, now: "2026-12-25T12:00:00Z" });
    expect(selected?.kind).toBe("flight");
    if (selected?.kind === "flight") {
      expect(selected.flight.id).toBe("ua2096");
      expect(selected.label).toBe("Next Flight");
      expect(selected.connectingFlight?.id).toBe("ua7945");
    }
  });

  it("marks an airborne leg as In Flight, advances mid-trip to NH63, and orders return legs across the Date Line", () => {
    const airborne = selectNextTransit({ flights: japanFebFlights, now: "2027-02-11T14:30:00Z" });
    expect(airborne?.kind === "flight" && airborne.flight.id).toBe("ua2096");
    expect(airborne?.label).toBe("In Flight");

    const midTrip = selectNextTransit({ flights: japanFebFlights, now: "2027-02-13T00:00:00Z" });
    expect(midTrip?.kind === "flight" && midTrip.flight.id).toBe("nh63");

    const returnDay = selectNextTransit({ flights: japanFebFlights, now: "2027-02-23T10:00:00Z" });
    expect(returnDay?.kind === "flight" && returnDay.flight.id).toBe("ua7939");
    expect(returnDay?.kind === "flight" && returnDay.connectingFlight?.id).toBe("ua2019");
  });

  it("picks an upcoming train if it departs before the next flight", () => {
    const train: Train = {
      id: "tr-1",
      origin: "Tokyo",
      destination: "Kyoto",
      date: "2027-02-14",
      departTime: "09:00",
      arriveTime: "11:15",
      arriveDate: "2027-02-14",
      seat: "12A",
      trainName: "Nozomi",
      trainNumber: "21",
      car: "7",
      confirmation: "EX123",
      confirmationUrl: null,
      documents: [],
      notes: "",
      travelers: "",
      updatedBy: null,
    };
    const next = selectNextTransit({ flights: japanFebFlights, trains: [train], now: "2027-02-13T00:00:00Z" });
    expect(next?.kind).toBe("train");
    expect(next?.label).toBe("Next Train");
  });
});
