import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/expenses/summary/route";
import type { ExpenseStatus } from "../src/lib/contract";
import * as db from "../src/lib/db";
import * as fx from "../src/lib/fx";
import * as tracker from "../src/lib/tracker";
import { addTripMember, createTrip } from "../src/lib/trips";
import { openTestSession, readHeaders, TEST_TRIP } from "./helpers";

const empty = { loggedCount: 0, loggedTotalJpy: 0, loggedTotalUsd: 0, draftCount: 0, failedCount: 0 };
const owner = { id: "m-jarrod", name: "Jarrod" };
let cookie: string;
let member: string;
let trip: string;

beforeAll(async () => {
  cookie = await openTestSession();
  member = await openTestSession("Joel");
  trip = (await createTrip(owner, { name: "Shared" })).id;
  await addTripMember(trip, "m-joel");
});

afterEach(() => vi.restoreAllMocks());

function read(session: string, header: string, query = "") {
  return GET(new Request("http://local/api/expenses/summary" + query, { headers: readHeaders(session, header) }));
}

async function insert(id: string, status: ExpenseStatus, totalJpy: number, totalUsd: number, retry?: Date, tripId = trip) {
  const payload = { date: "2026-05-01", description: "Lunch", participants: ["Joel"], totalJpy, totalUsd };
  await db.sql(
    "insert into expenses (id, trip_id, status, payload, tracker_retry_at) values ($1,$2,$3,$4::jsonb,$5)",
    [id, tripId, status, JSON.stringify(payload), retry ?? null],
  );
}

it("returns all five fields for empty, draft-only and discarded trips", async () => {
  const solo = (await createTrip(owner, { name: "Solo" })).id;
  expect(await (await read(cookie, solo)).json()).toEqual({ summary: empty });
  await insert("pending", "draft", 100, 1, undefined, solo);
  expect(await (await read(cookie, solo)).json()).toEqual({ summary: { ...empty, draftCount: 1 } });
  await db.sql("update expenses set status = 'discarded' where trip_id = $1", [solo]);
  expect(await (await read(cookie, solo)).json()).toEqual({ summary: empty });
});

it("counts effective failures in spending once and keeps repeated owner and member reads private and read-only", async () => {
  await insert("other", "logged", 5000, 30, undefined, TEST_TRIP);
  await insert("logged", "logged", 11, 0.1);
  await insert("failed", "failed", 22, 0.2);
  expect((await (await read(cookie, trip)).json()).summary.loggedTotalUsd).toBe(0.3);
  await insert("sent", "sent", 100, 1);
  await insert("active", "sending", 200, 2, new Date(Date.now() + 60000));
  await insert("expired", "sending", 300, 3, new Date(Date.now() - 60000));
  await insert("missing", "sending", 400, 4);
  await insert("draft", "draft", 500, 5);
  await insert("discarded", "discarded", 600, 6);

  const queries = vi.spyOn(db, "sql");
  const transaction = vi.spyOn(db, "transaction");
  const send = vi.spyOn(tracker, "sendToTracker");
  const quote = vi.spyOn(fx, "getFxQuote");
  for (const response of [
    await read(cookie, ` ${trip} `, `?trip=${TEST_TRIP}`),
    await read(member, " ", `?trip=${trip}`),
  ]) {
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      summary: { loggedCount: 6, loggedTotalJpy: 1033, loggedTotalUsd: 10.3, draftCount: 1, failedCount: 3 },
    });
  }
  expect(queries).toHaveBeenCalled();
  for (const [statement] of queries.mock.calls) expect(statement).toMatch(/^\s*select\b/i);
  expect(transaction).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(quote).not.toHaveBeenCalled();
});

it("requires a ready profile, a trip selector and membership", async () => {
  expect((await read("", trip)).status).toBe(401);
  expect((await read("nhq_test_sub=user:unfinished", trip)).status).toBe(401);
  expect((await read(cookie, "")).status).toBe(400);
  expect((await read(cookie, " ", "?trip=%20")).status).toBe(400);
  const outsider = await openTestSession("Sam");
  for (const id of [trip, "unknown"]) {
    const response = await read(outsider, id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Trip not found" });
  }
});

it("sanitizes database failures", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(db, "sql").mockRejectedValueOnce(new Error("private database details"));
  const response = await read(cookie, trip);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "Server error" });
});
