import { beforeAll, describe, expect, it } from "vitest";
import { POST as register } from "../src/app/api/register/route";
import { GET as listTrips, POST as createTrip } from "../src/app/api/trips/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as createInvite, PUT as resetPin } from "../src/app/api/trips/[id]/invites/route";
import { DELETE as removeMember } from "../src/app/api/trips/[id]/route";
import { POST as acceptInvite } from "../src/app/api/invites/[token]/route";
import { POST as useReset } from "../src/app/api/pin-reset/route";
import { cookieFrom, mutateHeaders, openTestSession } from "./helpers";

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

    const outsider = await register(
      new Request("http://local/api/register", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Mika", pin: "24681357" }),
      }),
    );
    const mika = cookieFrom(outsider);
    const mikaId = ((await outsider.json()) as { me: { id: string } }).me.id;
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
    const stale = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie: mika, "x-nippon-trip": solo.id } }),
    );
    expect(stale.status).toBe(401);
    const { POST: unlock } = await import("../src/app/api/unlock/route");
    const signedIn = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Mika", pin: "86421357" }),
      }),
    );
    expect(signedIn.status).toBe(200);
    const mikaAfterReset = cookieFrom(signedIn);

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
  });
});
