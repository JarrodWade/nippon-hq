import { beforeAll, describe, expect, it } from "vitest";
import { POST as register } from "../src/app/api/register/route";
import { POST as createTrip } from "../src/app/api/trips/route";
import { PUT as resetPin } from "../src/app/api/trips/[id]/invites/route";
import { POST as acceptInvite } from "../src/app/api/invites/[token]/route";
import { POST as createInvite } from "../src/app/api/trips/[id]/invites/route";
import { GET as readReset, POST as useReset } from "../src/app/api/pin-reset/route";
import { GET as sessionGet } from "../src/app/api/session/route";
import { GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { GET as getToken, PUT as putToken } from "../src/app/api/tracker-token/route";
import { POST as unlock } from "../src/app/api/unlock/route";
import { cookieFrom, mutateHeaders, openTestSession, TEST_PIN } from "./helpers";

describe("PIN reset", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("lets the owner issue a reset without taking the member session, chat, or tracker token", async () => {
    const jarrod = await openTestSession("Jarrod");
    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(jarrod),
        body: JSON.stringify({ name: "Reset trip", month: 4 }),
      }),
    );
    expect(created.status).toBe(200);
    const trip = (await created.json()).trip as { id: string };

    const registered = await register(
      new Request("http://local/api/register", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Mika", pin: "24681357" }),
      }),
    );
    expect(registered.status).toBe(200);
    const mika = cookieFrom(registered);
    const mikaId = ((await registered.json()) as { me: { id: string } }).me.id;

    const invite = await createInvite(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "POST",
        headers: mutateHeaders(jarrod, trip.id),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    const inviteToken = (await invite.json()).token as string;
    const joined = await acceptInvite(
      new Request(`http://local/api/invites/${inviteToken}`, { method: "POST", headers: mutateHeaders(mika) }),
      { params: Promise.resolve({ token: inviteToken }) },
    );
    expect(joined.status).toBe(200);

    const saved = await putToken(
      new Request("http://local/api/tracker-token", {
        method: "PUT",
        headers: mutateHeaders(mika, trip.id),
        body: JSON.stringify({ token: "vpt_mika_private_token" }),
      }),
    );
    expect(saved.status).toBe(200);

    const chat = new FormData();
    chat.set("text", "Mika private hotel note");
    const posted = await messagesPost(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie: mika, "x-nippon-trip": trip.id },
        body: chat,
      }),
    );
    expect(posted.status).toBe(200);

    const issued = await resetPin(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "PUT",
        headers: mutateHeaders(jarrod, trip.id),
        body: JSON.stringify({ userId: mikaId }),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    expect(issued.status).toBe(200);
    const resetToken = (await issued.json()).token as string;

    const ownerView = await readReset(
      new Request(`http://local/api/pin-reset?token=${encodeURIComponent(resetToken)}`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(ownerView.status).toBe(200);
    expect(await ownerView.json()).toMatchObject({ name: "Mika", canSetPin: false });

    const ownerAttempt = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(jarrod, trip.id),
        body: JSON.stringify({ token: resetToken, pin: "11112222" }),
      }),
    );
    expect(ownerAttempt.status).toBe(403);
    expect(ownerAttempt.headers.get("set-cookie")).toBeNull();

    const ownerSession = await sessionGet(new Request("http://local/api/session", { headers: { cookie: jarrod } }));
    expect(((await ownerSession.json()) as { me: { name: string } }).me.name).toBe("Jarrod");

    const ownerChat = await messagesGet(
      new Request("http://local/api/messages", { headers: { cookie: jarrod, "x-nippon-trip": trip.id } }),
    );
    const ownerChatBody = (await ownerChat.json()) as { messages: { text: string }[] };
    expect(ownerChatBody.messages.some((message) => message.text.includes("Mika private hotel note"))).toBe(false);

    const ownerToken = await getToken(
      new Request("http://local/api/tracker-token", { headers: { cookie: jarrod, "x-nippon-trip": trip.id } }),
    );
    expect(await ownerToken.json()).toEqual({ saved: false });

    const memberView = await readReset(
      new Request(`http://local/api/pin-reset?token=${encodeURIComponent(resetToken)}`),
    );
    expect(await memberView.json()).toMatchObject({ name: "Mika", canSetPin: true });

    const changed = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ token: resetToken, pin: "86421357" }),
      }),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get("set-cookie")).toBeNull();
    expect(await changed.json()).toEqual({ ok: true });

    const stolen = await sessionGet(new Request("http://local/api/session"));
    expect(stolen.status).toBe(401);

    const signedIn = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Mika", pin: "86421357" }),
      }),
    );
    expect(signedIn.status).toBe(200);
    const mikaAfter = cookieFrom(signedIn);
    const memberSession = await sessionGet(new Request("http://local/api/session", { headers: { cookie: mikaAfter } }));
    expect(((await memberSession.json()) as { me: { name: string } }).me.name).toBe("Mika");

    const memberToken = await getToken(
      new Request("http://local/api/tracker-token", { headers: { cookie: mikaAfter, "x-nippon-trip": trip.id } }),
    );
    expect(await memberToken.json()).toEqual({ saved: true });

    const reused = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ token: resetToken, pin: "11112222" }),
      }),
    );
    expect(reused.status).toBe(404);
    const reusedView = await readReset(
      new Request(`http://local/api/pin-reset?token=${encodeURIComponent(resetToken)}`),
    );
    expect(reusedView.status).toBe(404);
  });

  it("refuses a reset when that person also belongs to a trip this owner does not own", async () => {
    const jarrod = await openTestSession("Jarrod");
    const joel = await openTestSession("Joel");

    const strangerTrip = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(joel),
        body: JSON.stringify({ name: "Joel trip", month: 6 }),
      }),
    );
    expect(strangerTrip.status).toBe(200);
    const joelTrip = (await strangerTrip.json()).trip as { id: string };

    const ownerTrip = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(jarrod),
        body: JSON.stringify({ name: "Invite trip", month: 7 }),
      }),
    );
    expect(ownerTrip.status).toBe(200);
    const trip = (await ownerTrip.json()).trip as { id: string };

    const invite = await createInvite(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "POST",
        headers: mutateHeaders(jarrod, trip.id),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    const inviteToken = (await invite.json()).token as string;
    const joined = await acceptInvite(
      new Request(`http://local/api/invites/${inviteToken}`, { method: "POST", headers: mutateHeaders(joel) }),
      { params: Promise.resolve({ token: inviteToken }) },
    );
    expect(joined.status).toBe(200);

    const listed = await sessionGet(new Request("http://local/api/session", { headers: { cookie: joel } }));
    const joelId = ((await listed.json()) as { me: { id: string } }).me.id;

    const issued = await resetPin(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "PUT",
        headers: mutateHeaders(jarrod, trip.id),
        body: JSON.stringify({ userId: joelId }),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    expect(issued.status).toBe(403);

    const stillJoel = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Joel", pin: TEST_PIN }),
      }),
    );
    expect(stillJoel.status).toBe(200);
    expect(joelTrip.id).toBeTruthy();
  });

  it("lets only one overlapping submit use a reset link", async () => {
    const jarrod = await openTestSession("Jarrod");
    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(jarrod),
        body: JSON.stringify({ name: "Once trip", month: 4 }),
      }),
    );
    expect(created.status).toBe(200);
    const trip = (await created.json()).trip as { id: string };

    const registered = await register(
      new Request("http://local/api/register", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "OnceMika", pin: "24681357" }),
      }),
    );
    expect(registered.status).toBe(200);
    const mika = cookieFrom(registered);
    const mikaId = ((await registered.json()) as { me: { id: string } }).me.id;

    const invite = await createInvite(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "POST",
        headers: mutateHeaders(jarrod, trip.id),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    const inviteToken = (await invite.json()).token as string;
    const joined = await acceptInvite(
      new Request(`http://local/api/invites/${inviteToken}`, { method: "POST", headers: mutateHeaders(mika) }),
      { params: Promise.resolve({ token: inviteToken }) },
    );
    expect(joined.status).toBe(200);

    const issued = await resetPin(
      new Request(`http://local/api/trips/${trip.id}/invites`, {
        method: "PUT",
        headers: mutateHeaders(jarrod, trip.id),
        body: JSON.stringify({ userId: mikaId }),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    expect(issued.status).toBe(200);
    const resetToken = (await issued.json()).token as string;

    const [first, second] = await Promise.all([
      useReset(
        new Request("http://local/api/pin-reset", {
          method: "POST",
          headers: mutateHeaders(),
          body: JSON.stringify({ token: resetToken, pin: "33334444" }),
        }),
      ),
      useReset(
        new Request("http://local/api/pin-reset", {
          method: "POST",
          headers: mutateHeaders(),
          body: JSON.stringify({ token: resetToken, pin: "55556666" }),
        }),
      ),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 404]);

    const pinA = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "OnceMika", pin: "33334444" }),
      }),
    );
    const pinB = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "OnceMika", pin: "55556666" }),
      }),
    );
    expect([pinA.status, pinB.status].filter((status) => status === 200)).toHaveLength(1);
  });
});
