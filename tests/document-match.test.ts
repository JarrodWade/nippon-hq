import { describe, expect, it } from "vitest";
import type { City, Flight, Idea, Stay } from "../src/lib/contract";
import { matchTripDocument } from "../src/lib/document-match";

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

const stay: Stay = {
  id: "stay-hyatt",
  cityId: tokyo.id,
  name: "Park Hyatt Tokyo",
  checkIn: "2027-05-12",
  checkOut: "2027-05-14",
  checkInTime: null,
  checkOutTime: null,
  url: null,
  mapUrl: null,
  confirmationUrl: null,
  confirmationImageId: null,
  documents: [],
  notes: "",
  updatedBy: null,
};

const flight: Flight = {
  id: "flight-nh61",
  airline: "NH",
  flightNumber: "61",
  fromPlace: "HND Haneda",
  toPlace: "CTS Sapporo",
  departAt: "2027-05-16T09:00:00",
  arriveAt: "2027-05-16T10:30:00",
  confirmation: "ABCDE1",
  confirmationUrl: null,
  documents: [],
  notes: "",
  travelers: "",
  updatedBy: null,
};

const idea: Idea = {
  id: "idea-planets",
  cityId: tokyo.id,
  category: "events",
  needsTypeReview: false,
  title: "teamLab Planets",
  area: "",
  notes: "",
  url: null,
  mapUrl: null,
  reservationUrl: null,
  ticketUrl: null,
  confirmationImageId: null,
  documents: [],
  day: 2,
  startTime: null,
  sortOrder: 0,
  score: 0,
  myVote: 0,
  createdBy: null,
  updatedBy: null,
  isSample: false,
};

const trip = { cities: [tokyo], stays: [stay], flights: [flight], ideas: [idea] };

describe("document match", () => {
  it("matches one existing stay, flight, or idea", () => {
    expect(matchTripDocument("Hotel: Park Hyatt Tokyo\nCheck-in 2027-05-12", trip)?.id).toBe(stay.id);
    expect(matchTripDocument("NH 61 HND CTS confirmation ABCDE1", trip)?.id).toBe(flight.id);
    expect(matchTripDocument("Tickets for teamLab Planets", trip)?.id).toBe(idea.id);
  });

  it("matches a city or day when no stay, flight, or idea is named", () => {
    expect(matchTripDocument("Tokyo rail pass notes", trip)).toEqual({
      kind: "city",
      id: tokyo.id,
      label: "Tokyo",
    });
    expect(matchTripDocument("Tokyo Day 2 walking plan", trip)).toEqual({
      kind: "day",
      id: `${tokyo.id}:2`,
      label: "Tokyo Day 2",
    });
  });

  it("leaves an unclear document unmatched", () => {
    expect(matchTripDocument("Travel insurance policy", trip)).toBeNull();
    expect(matchTripDocument("Park Hyatt Tokyo and NH 61 HND CTS", trip)).toBeNull();
  });

  it("does not attach Andaz Tokyo (Feb 21-23) to Sapporo Day 4 or Tokyo (1) when Tokyo (2) does not exist yet", () => {
    const tokyo1: City = {
      ...tokyo,
      id: "city-tokyo-1",
      name: "Tokyo",
      startDate: "2027-02-11",
      endDate: "2027-02-18",
      dayCount: 8,
    };
    const sapporo: City = {
      ...tokyo,
      id: "city-sapporo",
      name: "Sapporo",
      region: "Hokkaido",
      startDate: "2027-02-18",
      endDate: "2027-02-21",
      dayCount: 4,
    };
    const andazText = [
      "Andaz Tokyo Toranomon Hills",
      "Check-in: Sun, Feb 21, 2027",
      "Check-out: Tue, Feb 23, 2027",
      "Minato-ku, Tokyo, Japan",
    ].join("\n");
    expect(
      matchTripDocument(andazText, { cities: [tokyo1, sapporo], stays: [], flights: [], ideas: [] }),
    ).toBeNull();
  });
});
