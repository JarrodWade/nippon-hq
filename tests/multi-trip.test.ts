import { beforeAll, describe, expect, it } from "vitest";
import { GET as listTrips, POST as createTrip } from "../src/app/api/trips/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as createInvite, PUT as resetPin } from "../src/app/api/trips/[id]/invites/route";
import { DELETE as removeMember } from "../src/app/api/trips/[id]/route";
import { POST as acceptInvite } from "../src/app/api/invites/[token]/route";
import { POST as useReset } from "../src/app/api/pin-reset/route";
import { mutateHeaders, openTestSession, registerTestUser } from "./helpers";

describe("trips, invites, and isolation", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps the May trip, hides a second trip, and lets an invite join", async () => {
    const jarrod = await openTestSession("Jarrod");
    const may = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: jarrod, "x-nippon-trip": "trip-nippon-v3" } }),
    );
    expect(may.status).toBe(200);
    const mayBody = await may.json();
    expect(mayBody.trip.month).toBe(5);
    expect(mayBody.cities.some((city: { name: string }) => city.name === "Sapporo")).toBe(true);

    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(jarrod),
        body: JSON.stringify({ name: "Jarrod solo", month: 9 }),
      }),
    );
    expect(created.status).toBe(200);
    const solo = (await created.json()).trip as { id: string };

    const outsider = await registerTestUser("Mika");
    const mika = outsider.cookie;
    const mikaId = outsider.id;
    const hidden = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: mika, "x-nippon-trip": solo.id } }),
    );
    expect(hidden.status).toBe(404);

    const listed = await listTrips(new Request("http://local/api/trips", { headers: { cookie: mika } }));
    expect(((await listed.json()).trips as { id: string }[]).some((trip) => trip.id === solo.id)).toBe(false);

    const invite = await createInvite(
      new Request(`http://local/api/trips/${solo.id}/invites`, {
        method: "POST",
        headers: mutateHeaders(jarrod, solo.id),
      }),
      { params: Promise.resolve({ id: solo.id }) },
    );
    expect(invite.status).toBe(200);
    const token = (await invite.json()).token as string;
    const joined = await acceptInvite(
      new Request(`http://local/api/invites/${token}`, { method: "POST", headers: mutateHeaders(mika) }),
      { params: Promise.resolve({ token }) },
    );
    expect(joined.status).toBe(200);
    const opened = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: mika, "x-nippon-trip": solo.id } }),
    );
    expect(opened.status).toBe(200);
    expect((await opened.json()).trip.name).toBe("Jarrod solo");

    const reset = await resetPin(
      new Request(`http://local/api/trips/${solo.id}/invites`, {
        method: "PUT",
        headers: mutateHeaders(jarrod, solo.id),
        body: JSON.stringify({ userId: mikaId }),
      }),
      { params: Promise.resolve({ id: solo.id }) },
    );
    expect(reset.status).toBe(200);
    const resetToken = (await reset.json()).token as string;
    const changed = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ token: resetToken, pin: "86421357" }),
      }),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get("set-cookie")).toBeNull();
    const stillOpen = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: mika, "x-nippon-trip": solo.id } }),
    );
    expect(stillOpen.status).toBe(200);
    const mikaAfterReset = mika;

    const removed = await removeMember(
      new Request(`http://local/api/trips/${solo.id}`, {
        method: "DELETE",
        headers: mutateHeaders(jarrod, solo.id),
        body: JSON.stringify({ userId: mikaId }),
      }),
      { params: Promise.resolve({ id: solo.id }) },
    );
    expect(removed.status).toBe(200);
    const gone = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: mikaAfterReset, "x-nippon-trip": solo.id } }),
    );
    expect(gone.status).toBe(404);
    const redeem = (link: string) => acceptInvite(
      new Request(`http://local/api/invites/${link}`, { method: "POST", headers: mutateHeaders(mika) }),
      { params: Promise.resolve({ token: link }) },
    );
    expect((await redeem(token)).status).toBe(400);
    const fresh = await createInvite(
      new Request(`http://local/api/trips/${solo.id}/invites`, { method: "POST", headers: mutateHeaders(jarrod, solo.id) }),
      { params: Promise.resolve({ id: solo.id }) },
    );
    expect((await redeem((await fresh.json()).token)).status).toBe(200);
  });

  it("allows only the owner to soft-delete a trip, hides it from lists/bootstrap, and revokes invites", async () => {
    const owner = await openTestSession("Jarrod");
    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(owner),
        body: JSON.stringify({ name: "Old Test Trip", month: 4 }),
      }),
    );
    expect(created.status).toBe(200);
    const temp = (await created.json()).trip as { id: string };

    const invite = await createInvite(
      new Request(`http://local/api/trips/${temp.id}/invites`, {
        method: "POST",
        headers: mutateHeaders(owner, temp.id),
      }),
      { params: Promise.resolve({ id: temp.id }) },
    );
    expect(invite.status).toBe(200);
    const inviteToken = (await invite.json()).token as string;

    const friend = await registerTestUser("Kenji");
    const joined = await acceptInvite(
      new Request(`http://local/api/invites/${inviteToken}`, {
        method: "POST",
        headers: mutateHeaders(friend.cookie),
      }),
      { params: Promise.resolve({ token: inviteToken }) },
    );
    expect(joined.status).toBe(200);

    // Non-owner cannot delete the trip.
    const forbidden = await removeMember(
      new Request(`http://local/api/trips/${temp.id}`, {
        method: "DELETE",
        headers: mutateHeaders(friend.cookie, temp.id),
        body: JSON.stringify({ deleteTrip: true }),
      }),
      { params: Promise.resolve({ id: temp.id }) },
    );
    expect(forbidden.status).toBe(403);

    // Owner soft-deletes the trip.
    const deleted = await removeMember(
      new Request(`http://local/api/trips/${temp.id}`, {
        method: "DELETE",
        headers: mutateHeaders(owner, temp.id),
        body: JSON.stringify({ deleteTrip: true }),
      }),
      { params: Promise.resolve({ id: temp.id }) },
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true, deletedTripId: temp.id });

    // Hidden from GET /api/trips for both owner and former member.
    const ownerTrips = (await (await listTrips(new Request("http://local/api/trips", { headers: { cookie: owner } }))).json()).trips as { id: string }[];
    const friendTrips = (await (await listTrips(new Request("http://local/api/trips", { headers: { cookie: friend.cookie } }))).json()).trips as { id: string }[];
    expect(ownerTrips.some((trip) => trip.id === temp.id)).toBe(false);
    expect(friendTrips.some((trip) => trip.id === temp.id)).toBe(false);

    // Bootstrap returns 404.
    const boot = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: owner, "x-nippon-trip": temp.id } }),
    );
    expect(boot.status).toBe(404);

    // Existing invite token is revoked and can no longer be accepted.
    const latecomer = await registerTestUser("Yuki");
    const rejected = await acceptInvite(
      new Request(`http://local/api/invites/${inviteToken}`, {
        method: "POST",
        headers: mutateHeaders(latecomer.cookie),
      }),
      { params: Promise.resolve({ token: inviteToken }) },
    );
    expect(rejected.status).toBe(400);
  });
});
