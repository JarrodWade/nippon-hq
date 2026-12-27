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

it("matches a Journey date without a city and disambiguates repeat visits and rail tickets", () => {
  const trains = ["2027-05-12", "2027-05-17"].map(date => ({
    id: date, date, trainName: "Nozomi", trainNumber: "7", origin: "Tokyo", destination: "Kyoto",
    confirmation: "RAIL17", departTime: null, arriveTime: null, arriveDate: null,
    seat: "", car: "", confirmationUrl: null, documents: [], notes: "", travelers: "", updatedBy: null,
  }));
  const data = { ...trip, cities: [], trains, ideas: trains.map(t => ({ ...idea, id: t.id, scheduledDate: t.date })) };
  expect(matchTripDocument("Park pass 2027-05-17", data)).toMatchObject({ kind: "day", id: "2027-05-17" });
  expect(matchTripDocument("teamLab Planets 2027-05-17", data)).toMatchObject({ kind: "idea", id: "2027-05-17" });
  expect(matchTripDocument("RAIL17", data)).toBeNull();
  expect(matchTripDocument("RAIL17 Tokyo 2027-05-17", data)).toMatchObject({ kind: "train", id: "2027-05-17" });
});

it("requires evidence for numeric train references and matches Japanese station/service pairs", () => {
  const train = {
    id: "night", date: "2027-05-12", trainName: "のぞみ", trainNumber: "7", origin: "東京", destination: "京都",
    confirmation: "2003", departTime: "23:00", arriveTime: "01:30", arriveDate: null,
    seat: "", car: "", confirmationUrl: null, documents: [], notes: "", travelers: "", updatedBy: null,
  };
  const match = (text: string, confirmation = train.confirmation) =>
    matchTripDocument(text, { ...trip, trains: [{ ...train, confirmation }] });
  expect(match("Coffee ¥2003")).toBeNull();
  expect(match("Park pass 2027-05-12", "2027")?.kind).toBe("day");
  expect(match("Reservation number:2003")?.kind).toBe("train");
  expect(match("予約番号：２００３")?.kind).toBe("train");
  expect(match("JR 1234-5678", "1234-5678")?.kind).toBe("train");
  expect(match("JR 1234-56789", "1234-5678")).toBeNull();
  expect(match("のぞみ７号 東京駅 2027-05-13")?.kind).toBe("train");
  expect(match("のぞみ７号 東京駅 2027-05-14")?.kind).toBe("day");
  expect(match("のぞみ７１号 東京駅")).toBeNull();
});
