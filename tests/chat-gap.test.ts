import { expect, it } from "vitest";
import { gapContext } from "../src/lib/chat-gap";
import type { City, Flight, Idea, Stay, Train } from "../src/lib/contract";
import { buildJourney } from "../src/lib/journey";

const date = "2031-04-04";
const kyoto: City = {
  id: "kyoto", name: "Kyoto", region: "", timeZone: "Asia/Tokyo", latitude: null, longitude: null,
  dayCount: 1, startDate: date, endDate: date, sortOrder: 0, notes: "", isSample: false, updatedBy: null,
};
const train: Train = {
  id: "train", origin: "Kyoto Station", destination: "Tokyo", date, departTime: "12:00",
  arriveTime: "14:20", arriveDate: date, trainName: "Hikari", trainNumber: "1", seat: "", car: "",
  confirmation: "DO-NOT-INCLUDE", confirmationUrl: null, documents: [], notes: "private", travelers: "", updatedBy: null,
};
const idea: Idea = {
  id: "one", category: "sites", title: "Temple garden", cityId: kyoto.id, area: "North", day: null,
  startTime: null, score: 9, sortOrder: 1, notes: "", url: null, reservationUrl: null, ticketUrl: null,
  mapUrl: null, confirmationImageId: null, documents: [], myVote: 0, createdBy: null, updatedBy: null,
  needsTypeReview: false, isSample: false,
};
const stay: Stay = {
  id: "stay", name: "Inn", cityId: kyoto.id, checkIn: "2031-04-02", checkOut: date, checkInTime: null, checkOutTime: "10:30",
  url: null, mapUrl: null, confirmationUrl: null, confirmationImageId: null, documents: [], notes: "", updatedBy: null,
};
const base: Parameters<typeof gapContext>[0] = {
  text: "What can we do before our next train?", timeZone: "America/Los_Angeles", now: new Date("2031-04-04T01:00:00Z"),
  trip: { name: "Synthetic trip", month: 4, windowNote: "" }, cities: [kyoto], trains: [train], flights: [], stays: [],
  facts: [{ fact: "We love coffee" }], ideas: [
    idea, { ...idea, id: "cafe", title: "Station café", category: "coffee", score: 0 },
    { ...idea, id: "other", cityId: "unknown", area: "Osaka", title: "Other café" },
  ],
};

it("uses the station clock, not the device clock, and ranks matching local backlog without claiming travel time", () => {
  const { days, backlog } = buildJourney(base);
  const answer = gapContext({ ...base, days, backlog });
  expect(answer).toBe(gapContext(base));
  expect(answer).toContain("Hikari 1 from Kyoto Station 2031-04-04 12:00 Asia/Tokyo");
  expect(answer).toContain("120 min maximum before transit and buffer");
  expect(answer).toMatch(/Station café.*Temple garden/);
  expect(answer).toContain("Starting point unknown");
  expect(answer).not.toMatch(/Other café|DO-NOT-INCLUDE|private|weather|latitude/);
  expect(gapContext({ ...base, facts: [{ fact: "Avoid coffee" }] })).not.toContain("Station café");
});

it("skips unrelated prompts, confirms missing times and calls out earlier commitments", () => {
  for (const text of ["What time is our train?", "Translate before our train", "Add tea before our train", "What's the weather?"]) {
    expect(gapContext({ ...base, text })).toBe("");
  }
  expect(gapContext({ ...base, trains: [{ ...train, departTime: null }] })).toMatch(/Confirm the local date/);
  expect(gapContext({ ...base, stays: [stay] })).toMatch(/checkout Inn.*10:30.*30 min maximum/);
  const event = { ...idea, day: 1, startTime: "10:15" };
  expect(gapContext({ ...base, ideas: [event] })).toMatch(/activity Temple garden.*15 min maximum.*Avoid a detour/);
});

it("respects an overnight ride in progress, weather intent and location consent", () => {
  const ride = { ...train, id: "prior", origin: "Tokyo", destination: "Kyoto", date: "2031-04-03",
    departTime: "23:30", arriveTime: "11:00", arriveDate: null };
  const context = gapContext({ ...base, hasLocation: true, trains: [train, ride], text: "What can we do nearby in rain before the train?" });
  expect(context).toMatch(/In transit.*60 min maximum.*read_weather/);
  expect(context).not.toContain("Starting point unknown");
  expect(gapContext({ ...base, trains: [train, { ...ride, arriveTime: "12:30" }] })).toContain("No reliable free interval");
});

it("orders flights by the departure airport's time zone and handles a past trip", () => {
  const flight: Flight = { id: "air", fromPlace: "HND", toPlace: "SEA", departAt: date + "T11:05",
    arriveAt: null, airline: "Air", flightNumber: "A1", confirmation: "", confirmationUrl: null,
    documents: [], notes: "", travelers: "", updatedBy: null };
  expect(gapContext({ ...base, flights: [flight] })).toMatch(/flight .*11:05 Asia\/Tokyo.*65 min maximum/);
  expect(gapContext({ ...base, now: new Date("2031-04-11T12:30:00Z") })).not.toContain("min maximum");
});

it("does not let a later incomplete booking displace a known earlier train", () => {
  const later = { ...train, id: "later", date: "2031-04-05", departTime: null, arriveDate: "2031-04-05" };
  expect(gapContext({ ...base, trains: [later, train] })).toContain("120 min maximum");
  const clash = { ...idea, scheduledDate: date, startTime: train.departTime };
  expect(gapContext({ ...base, ideas: [clash] })).toContain("No reliable free interval");
});
