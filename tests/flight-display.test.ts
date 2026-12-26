import { describe, expect, it } from "vitest";
import type { Flight } from "../src/lib/contract";
import { parseFlightPlace, selectNextTransit } from "../src/lib/flight-display";

describe("parseFlightPlace", () => {

  it("reads United-style city strings without treating Los or San as airport codes", () => {
    expect(parseFlightPlace("Phoenix, AZ, US  (PHX)")).toEqual({ code: "PHX", city: "Phoenix" });
    expect(parseFlightPlace("Los Angeles, CA, US  (LAX)")).toEqual({ code: "LAX", city: "Los Angeles" });
    expect(parseFlightPlace("San Francisco, CA, US  (SFO)")).toEqual({ code: "SFO", city: "San Francisco" });
    expect(parseFlightPlace("Tokyo, JP  (HND)")).toEqual({ code: "HND", city: "Tokyo" });
    expect(parseFlightPlace("Tokyo, JP  (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
    expect(parseFlightPlace("Los Angeles, CA, US (LAX)")).toEqual({ code: "LAX", city: "Los Angeles" });
    expect(parseFlightPlace("San Francisco, CA, US (SFO)")).toEqual({ code: "SFO", city: "San Francisco" });
    expect(parseFlightPlace("Phoenix, AZ, US (PHX)")).toEqual({ code: "PHX", city: "Phoenix" });
    expect(parseFlightPlace("Tokyo, JP (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
    expect(parseFlightPlace("Tokyo, JP (HND)")).toEqual({ code: "HND", city: "Tokyo" });
    expect(parseFlightPlace("Narita (NRT)")).toEqual({ code: "NRT", city: "Tokyo" });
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

});
