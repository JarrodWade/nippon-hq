import { beforeAll, describe, expect, it } from "vitest";
import { POST as createTrip } from "../src/app/api/trips/route";
import { PUT as resetPin } from "../src/app/api/trips/[id]/invites/route";
import { POST as acceptInvite } from "../src/app/api/invites/[token]/route";
import { POST as createInvite } from "../src/app/api/trips/[id]/invites/route";
import { GET as readReset, POST as useReset } from "../src/app/api/pin-reset/route";
import { GET as sessionGet } from "../src/app/api/session/route";
import { GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { GET as getToken, PUT as putToken } from "../src/app/api/tracker-token/route";
import { mutateHeaders, openTestSession, registerTestUser } from "./helpers";
import { sql } from "../src/lib/db";

describe("PIN reset", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("retires PIN resets without exposing member sessions, chat or tracker tokens", async () => {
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

    const registered = await registerTestUser("Mika");
    await sql("update users set pin_hash = 'legacy-only' where id = $1", [registered.id]);
    const mika = registered.cookie;
    const mikaId = registered.id;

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
    expect(issued.status).toBe(410);
    const resetToken = "retired-link";

    const ownerView = await readReset(
      new Request(`http://local/api/pin-reset?token=${encodeURIComponent(resetToken)}`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(ownerView.status).toBe(410);
    expect(await ownerView.json()).not.toHaveProperty("name");

    const ownerAttempt = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(jarrod, trip.id),
        body: JSON.stringify({ token: resetToken, pin: "11112222" }),
      }),
    );
    expect(ownerAttempt.status).toBe(410);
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
    expect(memberView.status).toBe(410);

    const changed = await useReset(
      new Request("http://local/api/pin-reset", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ token: resetToken, pin: "86421357" }),
      }),
    );
    expect(changed.status).toBe(410);
    expect(changed.headers.get("set-cookie")).toBeNull();

    const stolen = await sessionGet(new Request("http://local/api/session"));
    expect(stolen.status).toBe(401);

    expect(await sql("select pin_hash from users where id = $1", [mikaId])).toEqual([{ pin_hash: "legacy-only" }]);
    const mikaAfter = mika;
    const memberSession = await sessionGet(new Request("http://local/api/session", { headers: { cookie: mikaAfter } }));
    expect(((await memberSession.json()) as { me: { name: string } }).me.name).toBe("Mika");

    const memberToken = await getToken(
      new Request("http://local/api/tracker-token", { headers: { cookie: mikaAfter, "x-nippon-trip": trip.id } }),
    );
    expect(await memberToken.json()).toEqual({ saved: true });
  });
});
