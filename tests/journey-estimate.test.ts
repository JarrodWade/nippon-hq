import { expect, it, vi, afterEach } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { PUT as visibility } from "../src/app/api/transit/visibility/route";
import { PUT } from "../src/app/api/transit/estimate/route";
import { POST } from "../src/app/api/transit/route";
import { type Bootstrap } from "../src/lib/contract";
import { buildJourney, connection } from "../src/lib/journey";
import { transferSignature, transferWindow } from "../src/lib/journey-transit";
import { createIdea, updateIdea } from "../src/lib/plan";
import { createTrip, addTripMember, removeTripMember } from "../src/lib/trips";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { mutateHeaders, openTestSession, registerTestUser } from "./helpers";
import * as provider from "../src/lib/ekispert";
import { sql } from "../src/lib/db";

const actor = { name: "Aki", via: "app" as const };
const date = "2035-03-04";
const estimate = { travel: 60, buffer: 15, confirmed: true };
const query = { from: "Kansai Airport", to: "Kyoto", date, time: "16:30", mode: "arrival" };
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function fixture() {
  const cookie = await openTestSession();
  const user = currentUser();
  const { id } = await createTrip(user, { name: "Synthetic transfer" });
  const run = <T>(fn: () => Promise<T>) => runWithTrip({ tripId: id, user, role: "owner" }, fn);
  await run(() => createIdea({ title: "Kansai Airport Station", scheduledDate: date, category: "sites", startTime: "14:20" }, actor));
  const { value: show } = await run(() => createIdea({ title: "Kyoto Show", scheduledDate: date, category: "events", startTime: "17:00" }, actor));
  async function load(auth = cookie) {
    const res = await bootstrap(new Request("http://local/api/bootstrap", { headers: mutateHeaders(auth, id) }));
    expect(res.status).toBe(200);
    return await res.json() as Bootstrap;
  }
  const body = await load();
  const [a,b] = buildJourney(body).days[0].items;
  const key = transferSignature(a,b,date,false,connection(a,b)!, transferWindow(a,b,date,false,[]));
  function request(method: "PUT" | "POST", data: unknown, auth = cookie, trip = id) {
    return new Request("http://local/api/transit", { method, headers: mutateHeaders(auth, trip), body: JSON.stringify(data) });
  }
  const save = (value: unknown, auth = cookie, trip = id) => PUT(request("PUT", { key, estimate: value }, auth, trip));
  return { key, run, show, id, load, save, request, cookie };
}

it("keeps transit off by default and saves visibility per member per trip without losing estimates", async () => {
  const { key, id, request, load, save, cookie } = await fixture();
  const second = await createTrip(currentUser(), { name: "Separate trip" });
  const other = await registerTestUser("Transit Viewer");
  const put = (showTransit: boolean, auth = cookie) => visibility(request("PUT", { showTransit }, auth));
  expect((await load()).transit?.showTransit).toBe(false);
  expect((await put(true, other.cookie)).status).toBe(404);
  for (const input of [{}, { showTransit: "false" }, { showTransit: true, userId: other.id }]) {
    expect((await visibility(request("PUT", input))).status).toBe(400);
  }
  await addTripMember(id, other.id);
  expect((await put(true)).ok).toBe(true);
  expect((await load()).transit?.showTransit).toBe(true);
  expect((await load(other.cookie)).transit?.showTransit).toBe(false);
  const separate = await bootstrap(new Request("http://local/api/bootstrap", { headers: mutateHeaders(cookie, second.id) }));
  expect((await separate.json()).transit.showTransit).toBe(false);
  expect((await put(true, other.cookie)).ok).toBe(true);
  expect((await save(estimate)).ok).toBe(true);
  expect((await put(false)).ok).toBe(true);
  expect((await load()).transit).toMatchObject({ showTransit: false, estimates: { [key]: estimate } });
  expect((await load(other.cookie)).transit?.showTransit).toBe(true);
});

it("round trips private estimates across bootstrap, validates changes and rejects stale or cross-trip keys", async () => {
  const { key, run, show, id, load, save, cookie } = await fixture();
  const other = await registerTestUser("Transit Guest");
  expect((await save(estimate, other.cookie)).status).toBe(404);
  expect((await save(estimate, cookie, "trip-nippon-v3")).status).toBe(409);
  for (const value of [{...estimate, travel: 0}, {...estimate, travel: 0.5}, {...estimate, buffer: -2},
      {...estimate, travel: 1440}, {...estimate, confirmed: false}, {...estimate, travel: 150}]) {
    expect((await save(value)).status).toBe(400);
  }
  expect((await save(estimate)).ok).toBe(true);
  expect((await load()).transit?.estimates).toEqual({ [key]: estimate });
  await addTripMember(id, other.id);
  expect((await load(other.cookie)).transit?.estimates).toEqual({});
  expect((await save({ ...estimate, travel: 45 }, other.cookie)).ok).toBe(true);
  expect((await load()).transit?.estimates[key].travel).toBe(60);
  expect((await save(null)).ok).toBe(true);
  expect((await load()).transit?.estimates).toEqual({});
  expect((await load(other.cookie)).transit?.estimates[key].travel).toBe(45);
  await removeTripMember(id, other.id);
  expect(await sql("select * from journey_estimates where trip_id=$1", [id])).toHaveLength(0);
  await save(estimate);
  await run(() => updateIdea(show.id, { startTime: "18:00" }, actor));
  expect((await load()).transit?.estimates).toEqual({});
  expect((await save(estimate)).status).toBe(409);
  await run(() => updateIdea(show.id, { startTime: "17:00" }, actor));
  await run(() => createIdea({ title: "Tea", category: "coffee", scheduledDate: date, startTime: "16:00" }, actor));
  expect((await load()).transit?.estimates).toEqual({});
  expect((await save(estimate)).status).toBe(409);
});

it("requires a member, active leg, explicit budget and selected stations, with one request per attempt", async () => {
  const lookup = vi.spyOn(provider, "lookupSchedule").mockResolvedValue(null);
  vi.stubEnv("EKISPERT_API_KEY", "fake-test-key");
  vi.stubEnv("EKISPERT_DAILY_LIMIT", "");
  const { key, request, load } = await fixture();
  const search = () => POST(request("POST", { key, query }));
  expect((await search()).status).toBe(503);
  vi.stubEnv("EKISPERT_DAILY_LIMIT", "2");
  expect((await load()).transit?.enabled).toBe(true);
  expect((await POST(request("POST", { key, query }, ""))).status).toBe(401);
  expect((await POST(request("POST", { key: "missing", query }))).status).toBe(409);
  for (const change of [{ from: "Kyoto" }, { from: "Kyoto:Tokyo" }, { date: "2035-04-04" }, { time: "26:10" }]) {
    expect((await POST(request("POST", { key, query: { ...query, ...change } }))).status).toBe(400);
  }
  expect(lookup).not.toHaveBeenCalled();
  lookup.mockResolvedValueOnce({ checkedAt: Date.now(), legs: [] }).mockRejectedValueOnce(new Error("fake-test-key"));
  const res = await search();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(lookup).toHaveBeenCalledWith(query);
  const failed = await search();
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toContain("fake-test-key");
  expect((await search()).status).toBe(429);
  expect(lookup).toHaveBeenCalledTimes(2);
});
