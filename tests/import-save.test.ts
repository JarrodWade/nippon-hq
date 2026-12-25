import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { POST as save } from "../src/app/api/import/save/route";
import { POST as preview } from "../src/app/api/import/route";
import { undoChange } from "../src/lib/changes";
import { sql } from "../src/lib/db";
import { runWithTrip } from "../src/lib/trip-context";
import { mutateHeaders, openTestSession, TEST_TRIP } from "./helpers";

let cookie: string;
beforeAll(async () => {
  cookie = await openTestSession();
  await sql(`insert into trip_documents(id, trip_id, name, mime, kind, status, body)
             select 'source-' || i, $1, 'Confirmation', 'text/plain', 'email', 'waiting', 'Yamanashi booking'
             from generate_series(1, 10) i`, [TEST_TRIP]);
});
afterEach(() => vi.unstubAllGlobals());

function submit(documentIds: string[], items: unknown[]) {
  return save(new Request("http://local/api/import/save", {
    method: "POST", headers: mutateHeaders(cookie),
    body: JSON.stringify({ documentIds, waiting: true, items, approved: ["new:yamanashi", "trip"] }),
  }));
}

it("rejects oversized reviews and keeps only the confirmed batch", async () => {
  const ids = Array.from({ length: 9 }, (_, i) => "source-" + (i + 1));
  const form = new FormData();
  for (const id of ids) form.append("documentId", id);
  const response = await preview(new Request("http://local/api/import", {
    method: "POST", headers: { cookie, "x-nippon-trip": TEST_TRIP, "sec-fetch-site": "same-origin" }, body: form,
  }));
  expect(response.status).toBe(400);
  expect((await submit(ids, [])).status).toBe(400);
  expect((await submit(ids.slice(0, 8), [])).status).toBe(200);
  expect(await sql("select id from trip_documents where status = 'waiting' order by id")).toEqual([
    { id: "source-10" }, { id: "source-9" },
  ]);
});

it("rolls back the entire review on a late failure, replays a success once and undoes the plan together", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ results: [] }));
  const hotel = {
    kind: "hotel", title: "Orchard Hotel", city: "Yamanashi", notes: "", url: null,
    checkIn: "2030-04-11", checkOut: "2030-04-12", category: null, area: null,
    airline: null, flightNumber: null, fromPlace: null, toPlace: null, departAt: null, arriveAt: null,
    confirmation: null, travelers: null, seat: null, trainName: null, trainNumber: null, car: null,
  };
  const idea = { ...hotel, kind: "idea", title: "Orchard walk" };
  const trip = () => sql("select start_date, end_date from trips where id = $1", [TEST_TRIP]);
  const cities = () => sql("select id from cities where name = 'Yamanashi' and deleted_at is null");
  const stays = () => sql("select id from stays where name = 'Orchard Hotel' and deleted_at is null");
  const ideas = () => sql("select day from ideas where title = 'Orchard walk' and deleted_at is null");
  const before = await trip();
  const ids = ["source-10"];
  expect((await submit(ids, [hotel, { ...idea, notes: "x".repeat(4001) }])).status).toBe(400);
  expect(await cities()).toEqual([]);
  expect(await stays()).toEqual([]);
  expect(await trip()).toEqual(before);
  expect(await sql("select status from trip_documents where id = 'source-10'")).toEqual([{ status: "waiting" }]);
  const flight = { ...hotel, kind: "flight", flightNumber: "NH9876", fromPlace: "HND", toPlace: "CTS" };
  const train = { ...hotel, kind: "train", trainNumber: "9876", fromPlace: "Tokyo", toPlace: "Osaka" };
  const send = () => submit(ids, [hotel, idea, flight, train, flight, train]);
  const [first, concurrent] = await Promise.all([send(), send()]);
  expect(first.status).toBe(200);
  const receipt = await first.json();
  expect(receipt.changeId).toBeTypeOf("number");
  expect(await concurrent.json()).toEqual(receipt);
  expect(await (await send()).json()).toEqual(receipt);
  expect(await cities()).toHaveLength(1);
  expect(await stays()).toHaveLength(1);
  expect(await ideas()).toEqual([{ day: 1 }]);
  expect(await sql("select id from flights where flight_number = 'NH9876' and deleted_at is null")).toHaveLength(1);
  expect(await sql("select id from trains where train_number = '9876' and deleted_at is null")).toHaveLength(1);
  expect(await trip()).not.toEqual(before);
  await runWithTrip({ tripId: TEST_TRIP, user: { id: "m-jarrod", name: "Jarrod", photoUrl: null }, role: "owner" },
    () => undoChange(receipt.changeId, "Jarrod"));
  expect(await trip()).toEqual(before);
  expect(await cities()).toEqual([]);
  expect(await stays()).toEqual([]);
  expect(await ideas()).toEqual([]);
});
