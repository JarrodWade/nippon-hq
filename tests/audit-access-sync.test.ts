import { afterEach, expect, it, vi } from "vitest";
import { parseProfileEmails, emailIsAllowed } from "../src/lib/allowlist";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as profile, POST as saveProfile } from "../src/app/api/profile/route";
import { getTripMembership, listTripsForUser, listTripCardsForUser, removeTripMember } from "../src/lib/trips";
import { createInvite, acceptInvite } from "../src/lib/invites";
import { splitEqual } from "../src/lib/money";
import { addTripEmail } from "../src/lib/trip-documents";
import { createTripSync } from "../src/components/trip-sync";
import { sql } from "../src/lib/db";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const csv = "a@example.test,b@example.test,c@example.test,d@example.test";
const original = parseProfileEmails(csv)!;
const fifth = "fifth@example.test";
const enabled = JSON.stringify({ ...original, "m-fifth": fifth });

it("keeps the exact named and CSV assignments and rejects ambiguous additions", () => {
  expect(parseProfileEmails(JSON.stringify(original))).toEqual(original);
  expect(parseProfileEmails(enabled)).toEqual({ ...original, "m-fifth": fifth });
  expect(parseProfileEmails(csv + "," + fifth)).toBeNull();
  expect(parseProfileEmails(enabled.replace("{", '{"m-robby":"extra@example.test",'))).toBeNull();
  expect(parseProfileEmails(JSON.stringify({ ...original, "m-unknown": fifth }))).toBeNull();
  expect(parseProfileEmails(JSON.stringify({ ...original, "m-fifth": original["m-sam"] }))).toBeNull();
  expect(parseProfileEmails(JSON.stringify({ ...original, "m-fifth": "" }))).toBeNull();
  expect(emailIsAllowed(fifth)).toBe(false);
});

it("provisions the configured fifth profile once, with no inherited trips or identities", async () => {
  vi.stubEnv("ALLOWED_EMAILS", enabled);
  const cookie = "nhq_test_sub=synthetic-5; nhq_test_email=" + fifth;
  const get = (c: string) => profile(new Request("http://local/api/profile", { headers: readHeaders(c) }));
  const post = (body: unknown) => saveProfile(new Request("http://local/api/profile", {
    method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify(body),
  }));
  expect(await (await get(cookie)).json()).toMatchObject({ canCreate: true, unbound: [] });
  expect((await post({ action: "bind", userId: "m-sam" })).status).toBe(410);
  expect(await (await post({ action: "claim" })).json()).toEqual({ canCreate: true });
  expect(await sql("select id from users where id = 'm-fifth'")).toEqual([]);
  expect((await post({ action: "create", name: "Synthetic five" })).status).toBe(200);
  expect((await post({ action: "create", name: "Second name" })).status).toBe(403);
  expect((await get(cookie.replace(fifth, original["m-sam"]))).status).toBe(403);
  expect(await listTripsForUser("m-fifth")).toEqual([]);
  expect(await getTripMembership(TEST_TRIP, "m-fifth")).toBeFalsy();
  const req = () => bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
  expect((await req()).status).toBe(404);
  const invite = await createInvite(TEST_TRIP, { id: "m-jarrod", name: "Owner" });
  await acceptInvite(invite.token, { id: "m-fifth", name: "Synthetic five" });
  expect((await (await req()).json()).members.length).toBe(5);
  expect(splitEqual(1003, 5)).toEqual([201, 201, 201, 200, 200]);
  await removeTripMember(TEST_TRIP, "m-fifth");
  expect((await req()).status).toBe(404);
  vi.stubEnv("ALLOWED_EMAILS", csv);
  expect((await get(cookie)).status).toBe(403);
});

it("polls with an opaque per-person revision and reloads after changes, without listing mail externally", async () => {
  vi.stubEnv("BOOKING_FORWARD_ADDRESS", "bookings@example.test");
  vi.stubEnv("RESEND_API_KEY", "local-test");
  const fetch = vi.fn().mockRejectedValue(new Error("unexpected network"));
  vi.stubGlobal("fetch", fetch);
  const cookie = await openTestSession();
  const load = async (sync = "full", who = cookie) => {
    const headers = new Headers(readHeaders(who));
    headers.set("x-nippon-sync", sync);
    const result = await bootstrap(new Request("http://local/api/bootstrap", { headers }));
    expect(result.status).toBe(200);
    return result.json();
  };
  const first = await load();
  expect(first.revision).toMatch(/^[a-f0-9]{64}$/);
  expect(first.expenses).toEqual([]);
  expect(await load(first.revision)).toEqual({ unchanged: true });
  expect((await load(first.revision, await openTestSession("Joel"))).me.id).toBe("m-joel");
  await addTripEmail({ name: "New booking", text: "Review me" });
  const second = await load(first.revision);
  expect(second.revision).not.toEqual(first.revision);
  expect(await load(second.revision)).toEqual({ unchanged: true });
  expect(fetch).not.toHaveBeenCalled();
});

it("coalesces slow reads and follows concurrent writes with one fresh read", async () => {
  const calls: boolean[] = [];
  let finish!: () => void;
  const sync = createTripSync(async force => {
    calls.push(force);
    if (!force) await new Promise<void>(resolve => { finish = resolve; });
  });
  const requests = [sync.poll(), sync.poll(), sync.refresh(), sync.refresh(), sync.poll()];
  expect(calls).toEqual([false]);
  finish();
  await Promise.all(requests);
  expect(calls).toEqual([false, true]);
});

it("retains a return to the first city in the chronological trip card", async () => {
  await sql("insert into cities (id, name, trip_id, start_date, day_count) values ('ret-1','Tokyo',$1,'2031-05-04',1),('ret-2','Sapporo',$1,'2031-05-05',1),('ret-3','Tokyo',$1,'2031-05-06',1)", [TEST_TRIP]);
  const card = (await listTripCardsForUser("m-jarrod")).find(t => t.id === TEST_TRIP)!;
  expect(card.cityNames?.join(" → ")).toContain("Tokyo → Sapporo → Tokyo");
});

it("bounds a stalled bootstrap and gives the queued edit its own fresh signal", async () => {
  vi.useFakeTimers();
  try {
    const reads: AbortSignal[] = [];
    const sync = createTripSync(async (force, signal) => {
      reads.push(signal);
      if (!force) await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve()));
    });
    const pending = [sync.poll(), sync.refresh(), sync.refresh()];
    expect(reads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    await Promise.all(pending);
    expect(reads.map(signal => signal.aborted)).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
