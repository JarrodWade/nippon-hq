import { expect, it } from "vitest";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { POST as save } from "../src/app/api/import/save/route";
import { sql } from "../src/lib/db";
import { bookingRiders } from "../src/lib/import-booking";
import { blankImportItem } from "../src/lib/import-evidence";
import { defaultTravelers, differentPassenger, outOfTrip, scheduleOnly } from "../src/lib/import-recommendations";
import { listIdeas } from "../src/lib/plan";
import { listFlights } from "../src/lib/flights";
import { addTripEmail, getTripDocument, saveDocumentExtraction } from "../src/lib/trip-documents";
import { mutateHeaders, openTestSession } from "./helpers";

const members = [{ id: "m-jarrod", name: "Jarrod" }, { id: "m-joel", name: "Joel" }];
const me = members[0]!.id;
const flight = blankImportItem({ kind: "flight", title: "AA27", flightNumber: "AA27", airline: "AA",
  fromPlace: "PHX", toPlace: "LAX", departAt: "2032-03-10T10:00:00", arriveAt: "2032-03-10T11:20:00",
  travelers: "Someone Else", seat: "7F", confirmation: "NOTMINE", notes: "other ticket" });
const idea = (title: string, checkIn = "2032-03-12") =>
  blankImportItem({ kind: "idea", title, category: "sites", checkIn });
const post = (cookie: string, body: object) => save(new Request("http://local/api/import/save", {
  method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify(body),
}));

it("defaults flights to the importer and stays and rail to everyone, preserving personal seats", () => {
  for (const kind of ["hotel", "train"] as const)
    expect(defaultTravelers(blankImportItem({ kind, title: "Group" }), members, me).participantIds).toBeNull();
  expect(defaultTravelers(idea("Cafe"), members, me).participantIds).toBeUndefined();
  for (const travelers of ["Jarrod Wade", "WADE/JARRODMR", null]) {
    const own = defaultTravelers({ ...flight, travelers }, members, me);
    expect(own.participantIds).toEqual([me]);
    expect(differentPassenger(own, members)).toBe(false);
    expect(bookingRiders(own, members)[0]?.seat).toBe("7F");
  }
  const other = defaultTravelers({ ...flight, participantIds: ["m-joel"], travelers: "Joel" }, members, me);
  expect(other.participantIds).toEqual([me]);
  expect(differentPassenger(other, members)).toBe(true);
  expect(differentPassenger({ ...other, travelers: null, notes: "Check original: confirm passengers" }, members)).toBe(true);
  expect(differentPassenger({ ...other, travelers: "Jarrod and Joel" }, members)).toBe(true);
});

it("holds distant trips and allows a connection across New Year", () => {
  const dates = ["2031-12-31", "2032-01-01", "2032-06-01", "2033-01-02"].map(day => idea(day, day));
  expect(outOfTrip(dates, { startDate: "2032-01-01", endDate: "2032-01-08", month: 1 })).toEqual([false,false,true,true]);
  expect(outOfTrip(dates.slice(0, 3))).toEqual([false,false,true]);
  expect(outOfTrip([dates[2]!], { startDate: null, endDate: null, month: 1 })).toEqual([true]);
  expect(outOfTrip([dates[0]!, dates[2]!])).toEqual([true,true]);
});

it("does not attach a different passenger's ticket to the importer's flight", async () => {
  const cookie = await openTestSession();
  const doc = await addTripEmail({ text: "Ticket for a different passenger" });
  const row = scheduleOnly(defaultTravelers(flight, members, me));
  const response = await post(cookie, { documentIds: [doc.id], waiting: true, approved: [],
    items: [{ ...row, sourceDocumentId: doc.id, confirmation: "NOTMINE" }] });
  expect(response.status).toBe(200);
  const saved = (await listFlights()).find(f => f.flightNumber === "AA27");
  expect(saved?.participantIds).toEqual([me]);
  expect(JSON.stringify(saved)).not.toMatch(/NOTMINE|7F|other ticket/);
  expect((await getTripDocument(doc.id))?.attachedId).toBeFalsy();
});

it("commits ten messages once, retains held rows, and undoes the batch", async () => {
  const cookie = await openTestSession();
  const before = await listIdeas(null);
  const items = [];
  for (let i = 0; i < 10; i++) {
    const doc = await addTripEmail({ text: "Synthetic plan " + i });
    const item = { ...idea("Visit " + i), sourceDocumentId: doc.id };
    items.push(item);
    await saveDocumentExtraction(doc.id, { reviewed: true, extractionStatus: "ready",
      extractedItems: i === 0 ? [item, idea("Wrong year", "2031-03-12")] : [item] });
  }
  const id = items[0]!.sourceDocumentId;
  const keep = { id, count: 2, startedAt: null, indexes: [1] };
  const body = { documentIds: items.map(i => i.sourceDocumentId), items, waiting: true, approved: [], keepWaiting: [keep] };
  expect((await post(cookie, { ...body, keepWaiting: [{ ...keep, count: 3 }] })).status).toBe(409);
  expect(await listIdeas(null)).toEqual(before);
  const result = await post(cookie, body);
  expect(result.status).toBe(200);
  const receipt = await result.json();
  expect(await (await post(cookie, body)).json()).toEqual(receipt);
  expect(await listIdeas(null)).toHaveLength(before.length + 10);
  expect(await getTripDocument(id)).toMatchObject({ status: "waiting", extractionStatus: "needs_attention",
    extractedItems: [{ title: "Wrong year" }] });
  expect((await getTripDocument(items[1]!.sourceDocumentId))?.status).toBe("kept");
  const key = String(receipt.changeId);
  const undone = await undo(new Request("http://local/api/changes/" + key + "/undo", {
    method: "POST", headers: mutateHeaders(cookie), body: "{}",
  }), { params: Promise.resolve({ id: key }) });
  expect(undone.status).toBe(200);
  expect(await listIdeas(null)).toEqual(before);
});

it("retains original links when the remaining row is saved later", async () => {
  const cookie = await openTestSession();
  const { id } = await addTripEmail({ text: "Two activities" });
  const rows = ["First stop", "Second stop"].map(title => ({ ...idea(title), sourceDocumentId: id }));
  await saveDocumentExtraction(id, { reviewed: true, extractionStatus: "ready", extractedItems: rows });
  const base = { documentIds: [id], waiting: true, approved: [] };
  expect((await post(cookie, { ...base, items: [rows[0]], keepWaiting: [{ id, count: 2, indexes: [1], startedAt: null }] })).status).toBe(200);
  expect((await post(cookie, { ...base, items: [rows[1]] })).status).toBe(200);
  expect((await getTripDocument(id))?.status).toBe("kept");
  expect(await sql("select jsonb_array_length(attachment_targets) as n from trip_documents where id=$1", [id])).toEqual([{ n: 2 }]);
});
