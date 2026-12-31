import { expect, it } from "vitest";
import { changeKind } from "../src/components/import-draft";
import type { City, ImportItem, Stay, Train } from "../src/lib/contract";
import { blankImportItem } from "../src/lib/import-evidence";
import { reviewWarnings, suggestedCheckouts } from "../src/lib/import-review";

const trip = {
  cities: [], stays: [], flights: [], trains: [], ideas: [],
  trip: { name: "Spring", windowNote: "", month: 3, startDate: "2030-03-09", endDate: "2030-03-16" },
};
const rows = (...items: ImportItem[]) => items.map((item, i) => ({ item, key: String(i), docId: "doc" + i }));
const stay = blankImportItem({ kind: "hotel", title: "Maple Inn", city: "Tokyo", checkIn: "2030-03-09" });
const next = { ...stay, title: "River Lodge", city: "Kyoto", checkIn: "2030-03-12", checkOut: "2030-03-15" };
const flight = blankImportItem({ kind: "flight", title: "Outbound", fromPlace: "Tokyo (HND)", toPlace: "LAX",
  departAt: "2030-03-15T19:00:00", arriveAt: "2030-03-15T11:00:00" });
const train = blankImportItem({ kind: "train", title: "Hikari", fromPlace: "Tokyo Station", toPlace: "Kyoto",
  departAt: "2030-03-16T12:30:00", arriveAt: "2030-03-16T15:00:00" });

it("resolves only the visit warning and drops a hidden activity checkout when correcting the type", () => {
  const warning = "Check original: is this a visit or a stay? Edit the type if needed.";
  const idea = { ...stay, kind: "idea" as const, notes: warning + "\nBreakfast", checkOut: "2030-03-10" };
  const corrected = changeKind(idea, "hotel");
  expect(corrected).toMatchObject({ notes: "Breakfast", checkIn: stay.checkIn, checkOut: null, proposedStay: true });
  const inferred = suggestedCheckouts(trip, rows(corrected, next)).get("0")!;
  expect(inferred.date).toBe(next.checkIn);
  expect(reviewWarnings(trip, rows({ ...corrected, checkOut: inferred.date }, next)).size).toBe(0);
  const other = changeKind({ ...idea, notes: "Check original: verify nights." }, "hotel");
  expect(other.notes).toBe("Check original: verify nights.");
  expect(suggestedCheckouts(trip, rows(other, next)).size).toBe(0);
  expect(changeKind({ ...idea, notes: "3/9–3/10" }, "hotel").checkOut).toBe(idea.checkOut);
});

it("uses an exact saved reservation before later check-ins, retaining duplicate review", () => {
  const saved = { id: "one", name: stay.title, cityId: "tokyo", checkIn: stay.checkIn, checkOut: "2030-03-11" } as Stay;
  const source = { ...trip, cities: [{ id: "tokyo", name: "Tokyo" } as City], stays: [saved] };
  const match = suggestedCheckouts(source, rows(stay, next)).get("0")!;
  expect(match).toMatchObject({ date: saved.checkOut, reason: "Checkout matches the saved stay at Maple Inn." });
  expect(reviewWarnings(source, rows({ ...stay, checkOut: match.date })).get("0")?.join(" ")).toContain("Already on this trip");
  for (const changes of [{ city: "Osaka" }, { title: "Another Inn" }, { targetId: "new" },
    { participantIds: ["a"] }, { checkOut: "2030-03-10" }]) {
    expect(suggestedCheckouts(source, rows({ ...stay, ...changes }, next)).size).toBe(0);
  }
  expect(suggestedCheckouts({ ...source, stays: [saved, { ...saved, id: "two" }] }, rows(stay)).size).toBe(0);
});

it("prefers a matching hotel check-in to travel and skips a disjoint group's stay", () => {
  const mine = { ...stay, participantIds: ["aki"] };
  const other = { ...next, checkIn: "2030-03-10", participantIds: ["ren"] };
  const entries = rows(mine, other, { ...next, participantIds: ["aki"] }, { ...flight, participantIds: ["aki"] });
  expect(suggestedCheckouts(trip, entries).get("0")).toEqual({
    date: next.checkIn, hotel: next.title, reason: "Checkout inferred from check-in at River Lodge.",
  });
});

it("bounds the next hotel by the trip end and checks international departures for a return", () => {
  const beyondTrip = { ...next, checkIn: "2030-03-17", checkOut: "2030-03-18" };
  const outbound = { ...flight, departAt: "2030-03-10T13:00:00", arriveAt: "2030-03-10T18:00:00", toPlace: "TPE" };
  const back = { ...outbound, fromPlace: "TPE", toPlace: "NRT", departAt: "2030-03-11T11:00:00", arriveAt: "2030-03-11T15:00:00" };
  expect(suggestedCheckouts(trip, rows(stay, beyondTrip)).size).toBe(0);
  expect(suggestedCheckouts(trip, rows(stay, next, outbound)).size).toBe(0);
  expect(suggestedCheckouts(trip, rows(stay, next, outbound, back), new Set(), { "3": true }).size).toBe(0);
  for (const legs of [
    [outbound, back], [{ ...outbound, toPlace: "CTS" }], [{ ...outbound, kind: "train" as const, fromPlace: "Tokyo", toPlace: "Kyoto" }],
  ]) expect(suggestedCheckouts(trip, rows(stay, next, ...legs)).get("0")?.date).toBe(next.checkIn);
  const mine = { ...stay, participantIds: ["aki"] };
  expect(suggestedCheckouts(trip, rows(mine, { ...next, participantIds: ["aki"] },
    { ...outbound, participantIds: ["ren"] })).get("0")?.date).toBe(next.checkIn);
});

it("offers the local departure date for review on an outbound flight or a supported train", () => {
  expect(suggestedCheckouts(trip, rows(stay, flight)).get("0")).toMatchObject({
    date: "2030-03-15", reason: expect.stringContaining("flight from Tokyo (HND) to LAX"), reviewOnly: true,
  });
  expect(suggestedCheckouts(trip, rows(stay, train)).get("0")).toMatchObject({
    date: "2030-03-16", reason: expect.stringContaining("train from Tokyo Station to Kyoto"), reviewOnly: true,
  });
  const savedTrain = { origin: "Shinagawa", destination: "Kyoto", date: "2030-03-13", trainNumber: "1" } as Train;
  const source = { ...trip, trains: [savedTrain], cities: [{ name: "Kyoto", startDate: "2030-03-13" } as City] };
  expect(suggestedCheckouts(source, rows(stay)).get("0")).toMatchObject({ date: savedTrain.date, reviewOnly: true });
  expect(stay.checkOut).toBeNull();
});

it("does not interpret the trip boundary, a day trip, other travelers or ambiguous routes as checkout", () => {
  const back = { ...train, fromPlace: "Kyoto", toPlace: "Tokyo", departAt: "2030-03-16T18:00:00", arriveAt: null };
  for (const travel of [
    [], [train, back], [flight, train], [{ ...train, toPlace: "Shinagawa" }], [{ ...train, toPlace: "Shibuya" }],
    [{ ...train, departAt: "2030-03-10", arriveAt: "2030-03-10" }],
    [{ ...flight, departAt: "2030-03-17", arriveAt: null }], [{ ...flight, fromPlace: "KIX" }],
    [{ ...flight, participantIds: ["ren"] }], [{ ...train, optionalPlan: true }],
  ]) expect(suggestedCheckouts(trip, rows(stay, ...travel)).size).toBe(0);
  expect(suggestedCheckouts(trip, rows(stay, flight), new Set(["1"])).size).toBe(0);
  expect(suggestedCheckouts(trip, rows(stay, train), new Set(), { "1": true }).size).toBe(0);
});
