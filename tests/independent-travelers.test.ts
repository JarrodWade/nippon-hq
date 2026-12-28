import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runInvites } from "../scripts/clerk-invite-setup";
import { POST as draft } from "../src/app/api/expenses/draft/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as update } from "../src/app/api/profile/route";
import { GET as session } from "../src/app/api/session/route";
import { GET as list, POST as create } from "../src/app/api/trips/route";
import { POST as invite } from "../src/app/api/trips/[id]/invites/route";
import { POST as join } from "../src/app/api/invites/[token]/route";
import { parseProfileEmails, profileIdForAllowlistedEmail } from "../src/lib/allowlist";
import { sql } from "../src/lib/db";
import { getTripMembership, removeTripMember } from "../src/lib/trips";
import { MAY_TRIP_ID } from "../src/lib/trip-context";

const { auth, currentUser } = vi.hoisted(() => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth, currentUser }));

const original = parseProfileEmails("one@example.test,two@example.test,three@example.test,four@example.test")!;
const six = "six@example.test";
const seven = "seven@example.test";
const guests = { "m-guest-a6": six, "m-guest-b7": seven };
const configured = { ...original, "m-fifth": "five@example.test", ...guests };
const config = JSON.stringify(configured);
function identity(email: string, verified = true, id = "user_six") {
  auth.mockResolvedValue({ userId: id, sessionId: "session_" + id });
  currentUser.mockResolvedValue({ id, primaryEmailAddressId: "primary", primaryEmailAddress: {
    id: "primary", emailAddress: email, verification: { status: verified ? "verified" : "unverified" },
  } });
}
const get = (trip = MAY_TRIP_ID) => new Request("http://local/api", { headers: { "x-nippon-trip": trip } });
const post = (body: object) => new Request("http://local/api", {
  method: "POST", headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" }, body: JSON.stringify(body),
});
const claim = () => update(post({ action: "claim" }));
const setup = (name: string) => update(post({ action: "create", name }));

beforeEach(async () => {
  await sql("select 1");
  vi.stubEnv("VITEST", "false");
  vi.stubEnv("ALLOWED_EMAILS", config);
  vi.stubEnv("CLERK_PUBLISHABLE_KEY", "synthetic");
  vi.stubEnv("CLERK_SECRET_KEY", "synthetic");
});
afterEach(() => vi.unstubAllEnvs());

it("keeps stable assignments regardless of order or fifth slot and rejects ambiguous configuration", () => {
  expect(parseProfileEmails(JSON.stringify({ ...guests, ...original }))).toEqual({ ...original, ...guests });
  expect(profileIdForAllowlistedEmail(" SIX@EXAMPLE.TEST ")).toBe("m-guest-a6");
  expect(profileIdForAllowlistedEmail("five@example.test")).toBe("m-fifth");
  for (const invalid of ["m-guest-", "m-guest-Name", "m-guest-../x", "m-unknown", "constructor", "__proto__"]) {
    expect(parseProfileEmails(JSON.stringify({ ...original, [invalid]: six }))).toBeNull();
  }
  expect(parseProfileEmails(JSON.stringify({ ...configured, "m-guest-b7": six.toUpperCase() }))).toBeNull();
  expect(parseProfileEmails(config.replace("{", '{"m-guest-a6":"repeat@example.test",'))).toBeNull();
  expect(parseProfileEmails(JSON.stringify({ ...guests, "m-fifth": six }))).toBeNull();
});

it("scopes the operator invitation to named recipients and never sends to everyone by default", async () => {
  const env = { ALLOWED_EMAILS: config, CLERK_SECRET_KEY: "synthetic", CLERK_INSTANCE_ID: "expected" };
  const send = vi.fn();
  const client = () => ({
    instance: { get: async () => ({ id: "expected", environmentType: "production" }) },
    invitations: { createInvitation: send },
  });
  await expect(runInvites(env, ["--send"], client)).rejects.toThrow("Select");
  await expect(runInvites(env, ["m-guest-c8","--send"], client)).rejects.toThrow("configured");
  await expect(runInvites({ ...env, CLERK_INSTANCE_ID: "different" }, ["m-guest-a6", "--send"], client)).rejects.toThrow("different instance");
  await runInvites(env, ["m-guest-a6"], client);
  expect(send).not.toHaveBeenCalled();
  await runInvites(env, ["m-guest-a6", "--send"], client);
  expect(send).toHaveBeenCalledExactlyOnceWith({ emailAddress: six, notify: true, redirectUrl: "https://nipponhq.app/unlock" });
});

it("admits an independent sixth traveler without inheriting trips and requires the owner to invite a seventh", async () => {
  identity(six, false);
  expect((await setup("Traveler Six")).status).toBe(403);
  identity(six);
  expect(await (await claim()).json()).toEqual({ canCreate: true });
  expect((await update(post({ action: "create", name: "Six", userId: "m-fifth" }))).status).toBe(400);
  const simultaneous = await Promise.all([setup("Traveler Six"), setup("Traveler Six")]);
  expect(simultaneous.map(r => r.status).sort()).toEqual([200, 403]);
  expect(await (await session(get())).json()).toMatchObject({ me: { id: "m-guest-a6" } });
  expect(await (await list(get())).json()).toMatchObject({ trips: [], pendingMail: [] });
  expect((await bootstrap(get())).status).toBe(404);
  const road = await create(post({ name: "Phoenix to Montgomery", destinationCountry: "US", startDate: "2027-01-07", endDate: "2027-01-09" }));
  expect(road.status).toBe(200);
  const tripId = (await road.json()).trip.id;
  const inviteHere = () => invite(post({}), { params: Promise.resolve({ id: tripId }) });
  const token = (await (await inviteHere()).json()).token;
  expect(token).toBeTruthy();
  const accept = () => join(post({}), { params: Promise.resolve({ token }) });
  identity(seven, true, "user_seven");
  expect((await accept()).status).toBe(401);
  expect((await setup("Traveler Seven")).status).toBe(200);
  expect((await bootstrap(get(tripId))).status).toBe(404);
  expect((await accept()).status).toBe(200);
  expect(await getTripMembership(tripId, "m-guest-b7")).toMatchObject({ role: "member" });
  expect((await inviteHere()).status).toBe(403);
  expect((await bootstrap(get())).status).toBe(404);
  expect(await (await bootstrap(get(tripId))).json()).toMatchObject({
    trip: { destinationCountry: "US", currency: "USD", transportMode: "driving" },
  });
  const gas = () => {
    const form = new FormData();
    form.set("text", "paid $123.45 for gas");
    form.set("currency", "USD");
    return draft(new Request("http://local/api/expenses/draft", {
      method: "POST", headers: { "x-nippon-trip": tripId, "sec-fetch-site": "same-origin" }, body: form,
    }));
  };
  expect(await (await gas()).json()).toMatchObject({ expense: { payload: { currency: "USD", totalCents: 12345 } } });
  await removeTripMember(tripId, "m-guest-b7");
  expect((await gas()).status).toBe(404);
  expect((await accept()).status).toBe(400);
  expect((await claim()).status).toBe(200);
  expect((await bootstrap(get(tripId))).status).toBe(404);

  identity(six, true, "other_account");
  expect((await claim()).status).toBe(403);
  identity(six);
  vi.stubEnv("ALLOWED_EMAILS", JSON.stringify(original));
  expect((await session(get())).status).toBe(403);
  vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({ ...configured, "m-guest-a6": "other@example.test", "m-guest-c8": six }));
  expect((await setup("Different profile")).status).toBe(403);
  identity("other@example.test", true, "new_account");
  expect((await setup("Replacement")).status).toBe(403);
  vi.stubEnv("ALLOWED_EMAILS", config);
  identity(six);
  expect((await bootstrap(get(tripId))).status).toBe(200);
  expect(await getTripMembership(tripId, "m-guest-a6")).toMatchObject({ role: "owner" });
});
