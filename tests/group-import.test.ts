import { expect, it } from "vitest";
import { parseFlightSections } from "../src/lib/flight-sections";
import { blankImportItem } from "../src/lib/import-evidence";
import { passengerIds, proposalService, serviceMatch } from "../src/lib/import-booking";
import { withPassengers } from "../src/lib/import-passengers";
import { reviewConnections, reviewWarnings } from "../src/lib/import-review";
import { saveImport } from "../src/lib/import-save";
import { listFlights } from "../src/lib/flights";
import { listTrains } from "../src/lib/trains";
import { listIdeas, listStays } from "../src/lib/plan";
import { currentTrip, runWithTrip } from "../src/lib/trip-context";
import { addTripEmail, addTripFile, getTripDocument, listTripDocuments } from "../src/lib/trip-documents";
import { previewSources } from "../src/lib/import-sources";
import type { ImportItem } from "../src/lib/contract";

const first = "m-jarrod", second = "m-joel";
const flight = blankImportItem({ kind: "flight", title: "IT212", airline: "Tigerair Taiwan", flightNumber: "IT212",
  fromPlace: "TPE Taipei", toPlace: "KIX Osaka", departAt: "2030-02-14T11:00:00", arriveAt: "2030-02-14T14:20:00",
  confirmation: "ONLY-ONE", travelers: "Jarrod", notes: "private itinerary", seat: "4A", url: "https://example.org/manage/one" });
const train = blankImportItem({ kind: "train", title: "Haruka 24", trainName: "Haruka", trainNumber: "24",
  fromPlace: "Kansai Airport", toPlace: "Kyoto", departAt: "2030-02-14T15:30:00", arriveAt: "2030-02-14T16:55:00",
  confirmation: "GROUP-RAIL" });
const stay = blankImportItem({ kind: "hotel", title: "Kyoto Garden Inn", city: "Kyoto", checkIn: "2030-02-14", checkOut: "2030-02-16" });
const empty = { cities: [], flights: [], trains: [], stays: [], ideas: [] };
const entries = (...items: ImportItem[]) => items.map((item, i) => ({ item, key: String(i), docId: "source-" + i }));
async function submit(items: ImportItem[], source = "Synthetic source") {
  const doc = await addTripEmail({ name: source, text: source });
  return saveImport({ documentIds: [doc.id], items: items.map(i => ({ ...i, sourceDocumentId: doc.id })), approved: [], waiting: true });
}

it("matches complete passenger lists only and never delegates through inferred riders", () => {
  const members = [{ id: first, name: "Jarrod" }, { id: second, name: "Joel" }];
  expect(passengerIds("WADE/JARRODMR, Joel", members)).toEqual([first, second]);
  for (const raw of ["Jarrod, Unknown", "Jar", "Everyone", "Jarrod/Unknown", "From Joel", "Jarrod, Jarrod"])
    expect(passengerIds(raw, members)).toEqual([]);
  expect(passengerIds("OTHER/JOEL", [{ id: second, name: "Joel Wade" }])).toEqual([]);
  expect(passengerIds("Joel", [...members, { name: "Joel T", id: "other" }])).toEqual([]);
  expect(parseFlightSections("Passenger: Joel\nPassenger: Jarrod", {}).travelers).toBeNull();
  const parsed = withPassengers({ ...flight, travelers: "Jarrod, Joel" }, members, [
    { name: "Joel", seat: "6B", car: null, room: null }, { name: "Jarrod", seat: "6A", car: null, room: null },
  ]);
  expect(parsed.participantIds).toEqual([first, second]);
  expect(parsed.reservation).toEqual({ riders: [{ memberId: first, seat: "6A" }, { memberId: second, seat: "6B" }] });
  expect(withPassengers(parsed, members, [{ name: "Other", seat: "5B", car: null, room: null }]).participantIds).toBeUndefined();
});

it("separates same-day connections, conflicting legs, dates, locations, and incomplete evidence", () => {
  const match = (a: ImportItem, b: ImportItem) => serviceMatch(proposalService(a), proposalService(b));
  expect(match(flight, { ...flight, confirmation: "OTHER", seat: "2D", fromPlace: "TPE" })).toBe("same");
  expect(match(flight, { ...flight, flightNumber: "IT216" })).toBeNull();
  expect(match(flight, { ...flight, departAt: "2030-02-14T12:30:00" })).toBeNull();
  expect(match(flight, { ...flight, departAt: null })).toBeNull();
  expect(match(flight, { ...flight, flightNumber: null })).toBe("check");
  expect(match(train, { ...train, trainNumber: "28" })).toBeNull();
  expect(match(stay, { ...stay, city: "Taipei" })).toBeNull();
  expect(match(stay, { ...stay, checkOut: null })).toBeNull();
  const own = { ...flight, participantIds: [first] };
  const theirs = { ...train, participantIds: [second] };
  expect(reviewConnections(empty, entries(own, { ...stay, participantIds: [second] }))).toEqual([]);
  expect(reviewConnections(empty, entries(own, stay, theirs))[0]?.option?.label).toContain("Haruka");
  const rooms = entries({ ...stay, participantIds: [first] }, { ...stay, title: "Second hotel", participantIds: [second] });
  expect(reviewWarnings(empty, rooms).size).toBe(0);
  expect(reviewWarnings(empty, entries(stay, { ...stay, title: "Second hotel" })).size).toBe(2);
});

it("links one flight for separate bookers without copying tickets, or leaking source existence", async () => {
  const file = { bytes: Buffer.from("two passengers"), name: "mixed.pdf", mime: "application/pdf" };
  const doc = await addTripFile(file);
  const firstItem = { ...flight, sourceDocumentId: doc.id };
  const otherLeg = { ...firstItem, departAt: "2030-02-17T12:30:00", arriveAt: "2030-02-17T14:30:00",
    fromPlace: "KIX", toPlace: "TPE", flightNumber: "IT213", confirmation: "MIXED", travelers: "Joel" };
  const input = { documentIds: [doc.id], waiting: true, items: [firstItem, firstItem, otherLeg], approved: [] };
  const result = await saveImport(input);
  expect(await saveImport(input)).toEqual(result);
  const find = async () => (await listFlights()).filter(f => f.departAt === flight.departAt);
  const original = (await find())[0]!;
  expect(original.reservations).toMatchObject([{ bookerId: first, confirmation: "ONLY-ONE", riders: [{ memberId: first, seat: "4A" }] }]);
  expect(original.reservations?.[0]?.originals).toMatchObject([{ name: "mixed.pdf" }]);
  const other = { ...currentTrip(), role: "member" as const, user: { id: second, name: "Joel" } };
  await runWithTrip(other, async () => {
    expect(await getTripDocument(doc.id)).toBeNull();
    const leg = (await listFlights()).find(f => f.departAt === otherLeg.departAt);
    expect(leg?.participantIds).toEqual([second]);
    expect(JSON.stringify(leg)).not.toMatch(/ONLY-ONE|MIXED|mixed.pdf|manage\/one/);
    expect((await previewSources("preview", [file], "", ""))[0]!.isDuplicate).toBe(false);
    expect(JSON.stringify(await find())).not.toMatch(/ONLY-ONE|private itinerary|manage\/one|mixed.pdf/);
    const own = { ...flight, travelers: "Joel", seat: "8D", confirmation: "ONLY-TWO", notes: "mine", url: null };
    await submit([own]);
    await submit([own], "Same ticket, another email");
    const rows = await find();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: original.id, participantIds: [first, second], reservations: [
      { canView: false, riders: [{ memberId: first }] },
      { canManage: true, confirmation: "ONLY-TWO", riders: [{ memberId: second, seat: "8D" }] },
    ] });
    expect(JSON.stringify(rows)).not.toMatch(/ONLY-ONE|private itinerary|manage\/one|mixed.pdf/);
    expect((await listTripDocuments()).some(d => d.id === doc.id)).toBe(false);
  });
  expect(JSON.stringify(await find())).not.toContain("ONLY-TWO");
  expect((await find())[0]!.reservations).toHaveLength(2);
});

it("keeps group rail, room assignments, extra reservations, transfers and shared food distinct", async () => {
  const roster = [first, second];
  const rail = { ...train, participantIds: roster, reservation: { riders: [
    { memberId: first, seat: "7B", car: "3" }, { memberId: second, seat: "7C", car: "3" },
  ] } };
  const extra = { ...train, participantIds: ["m-sam"], seat: "2A", car: "2", confirmation: "EXTRA" };
  const group = { ...stay, confirmation: "ROOMS", reservation: { riders: [{ memberId: first, room: "A" }, { memberId: second, room: "B" }] } };
  const privateRoom = { ...stay, confirmation: "EXTRA-ROOM", participantIds: [second] };
  const transfer = { ...train, fromPlace: "Kyoto", toPlace: "Tokyo", trainName: "Nozomi", trainNumber: "6" };
  const food = blankImportItem({ kind: "idea", title: "Group lunch", category: "food", notes: "Shared note" });
  await submit([rail, extra, rail, transfer, group, privateRoom, group, food]);
  const trains = (await listTrains()).filter(t => t.date === "2030-02-14");
  expect(trains).toHaveLength(2);
  expect(trains.find(t => t.trainNumber === "24")).toMatchObject({ participantIds: [...roster, "m-sam"],
    reservations: [{ riders: rail.reservation.riders }, { confirmation: "EXTRA", riders: [{ memberId: "m-sam", seat: "2A" }] }] });
  const stays = (await listStays()).filter(s => s.name === stay.title);
  expect(stays).toHaveLength(1);
  expect(stays[0]!.participantIds).toBeNull();
  expect(stays[0]!.reservations).toHaveLength(2);
  expect(stays[0]!.reservations![0]!.riders).toHaveLength(2);
  expect(stays[0]!.reservations![0]!.riders).toEqual(expect.arrayContaining(group.reservation.riders));
  expect((await listIdeas(null)).find(i => i.title === food.title)?.notes).toBe("Shared note");
});

it("rejects unresolved flights, forged access and mismatched targets without publishing a partial review", async () => {
  for (const bad of [
    { ...flight, travelers: null }, { ...flight, travelers: "Jarrod, Missing" },
    { ...flight, participantIds: ["not-a-member"] }, { ...flight, targetId: "wrong-service" },
    { ...flight, reservation: { riders: [], holderIds: [second] } },
    { ...flight, reservation: { riders: [], grantIds: [second] } },
    { ...flight, reservation: { riders: [], documents: [{ id: "private", name: "no", mime: "application/pdf" }] } },
  ]) await expect(submit([{ ...stay, title: "Rollback Inn" }, bad])).rejects.toThrow();
  expect((await listStays()).find(row => row.name === "Rollback Inn")).toBeUndefined();
});

it("requires a choice between identical services and verifies explicit links", async () => {
  const leg = { ...flight, flightNumber: "IT224", departAt: "2030-02-19T11:00:00", arriveAt: "2030-02-19T14:20:00" };
  const rows = async () => (await listFlights()).filter(f => f.departAt === leg.departAt);
  await submit([leg, { ...leg, targetId: "new", confirmation: "OTHER" }]);
  const matches = await rows();
  expect(matches).toHaveLength(2);
  const extra = { ...leg, travelers: "Joel", confirmation: "EXTRA" };
  await expect(submit([extra])).rejects.toThrow(/Several services/);
  const targetId = matches[0]!.id;
  await submit([{ ...extra, targetId }]);
  const saved = await rows();
  expect(saved).toHaveLength(2);
  expect(saved.find(f => f.id === targetId)?.reservations).toHaveLength(2);
  expect(saved.find(f => f.id !== targetId)?.reservations).toHaveLength(1);
  await expect(submit([{ ...extra, targetId, flightNumber: "IT229" }])).rejects.toThrow(/changed/);
});
