import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as session } from "../src/app/api/session/route";
import { GET as invitePreview, POST as joinTrip } from "../src/app/api/invites/[token]/route";
import { createInvite } from "../src/lib/invites";
import { getTripMembership, listTripsForUser } from "../src/lib/trips";
import { claimAssignedProfile } from "../src/lib/profile";
import { MAY_TRIP_ID } from "../src/lib/trip-context";
import { GET as readProfile, POST as updateProfile } from "../src/app/api/profile/route";
import { sql } from "../src/lib/db";
import { requireReadyPage, setupRedirectIfNeeded } from "../src/lib/page-access";
import { hashPin } from "./helpers";

const { auth, currentUser, redirect } = vi.hoisted(() => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(path); }),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth, currentUser }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect }));

const next = "/invite/trip-ticket";
const memberEmail = "joel@example.test";
const request = () => new Request("http://local/api/session");

function signIn(email: string, verified = true) {
  auth.mockResolvedValue({ userId: "user_joel", sessionId: "sess_joel" });
  currentUser.mockResolvedValue({
    id: "user_joel",
    firstName: "Joel",
    primaryEmailAddress: { emailAddress: email, verification: { status: verified ? "verified" : "unverified" } },
  });
}

function profileRequest(body: Record<string, string>) {
  return new Request("http://local/api/profile", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    body: JSON.stringify(body),
  });
}

describe("Clerk request boundary", () => {
  beforeEach(async () => {
    await sql(`update users set grok_sub = null, auth_sub = null, auth_email = null,
      grok_email = null, profile_ready_at = null where id in ('m-joel','m-robby','m-sam')`);
    // The DB module initializes with Vitest's in-memory target before this stub.
    vi.stubEnv("VITEST", "false");
    vi.stubEnv("CLERK_PUBLISHABLE_KEY", "test-publishable-key");
    vi.stubEnv("CLERK_SECRET_KEY", "test-secret-key");
    vi.clearAllMocks();
  });

  afterEach(() => vi.unstubAllEnvs());

  it("keeps a signed-out invitation destination and rejects legacy test cookies", async () => {
    auth.mockResolvedValue({ userId: null, sessionId: null });
    const result = await session(new Request(request(), { headers: { cookie: "nhq_test_sub=user_joel" } }));
    expect(result.status).toBe(401);
    expect((await updateProfile(profileRequest({ action: "claim" }))).status).toBe(401);
    expect(currentUser).not.toHaveBeenCalled();
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow(`/unlock?next=${encodeURIComponent(next)}`);
  });

  it.each([
    { email: "outsider@example.test", verified: true },
    { email: memberEmail, verified: false },
    { email: "abc@placeholder.com", verified: true },
  ])("keeps $email (verified $verified) outside the app", async ({ email, verified }) => {
    signIn(email, verified);
    expect((await session(request())).status).toBe(403);
    expect((await updateProfile(profileRequest({ action: "claim" }))).status).toBe(403);
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow("/closed");
  });

  it("requires a real session and never registers one from prefetch", async () => {
    signIn(memberEmail);
    auth.mockResolvedValue({ userId: "user_joel", sessionId: null });
    expect((await session(request())).status).toBe(401);
    auth.mockResolvedValue({ userId: "user_joel", sessionId: "sess_preview" });
    const preview = request();
    preview.headers.set("sec-purpose", "prefetch");
    expect((await readProfile(preview)).status).toBe(401);
    const seen = () => sql("select 1 from clerk_sessions_seen where session_id = 'sess_preview'");
    expect(await seen()).toHaveLength(0);
    expect((await readProfile(request())).status).toBe(200);
    expect(await seen()).toHaveLength(1);
  });

  it("resolves the primary address by its ID when the Clerk getter is absent", async () => {
    signIn(memberEmail);
    currentUser.mockResolvedValue({
      id: "user_joel", primaryEmailAddressId: "primary",
      emailAddresses: [
        { id: "other", emailAddress: "outsider@example.test", verification: { status: "verified" } },
        { id: "primary", emailAddress: memberEmail, verification: { status: "verified" } },
      ],
    });
    await expect(setupRedirectIfNeeded(next)).resolves.toBeUndefined();
  });

  it("requires a verified primary identity for the optional named slot and does not inherit trips", async () => {
    const fifth = "visitor@example.test";
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({
      "m-jarrod": "jarrod@example.test", "m-joel": memberEmail, "m-robby": "robby@example.test",
      "m-sam": "sam@example.test", "m-fifth": fifth,
    }));
    const register = () => updateProfile(profileRequest({ action: "create", name: "Test traveler" }));
    const login = (verified: boolean) => {
      auth.mockResolvedValue({ userId: "user_new", sessionId: "sess_new" });
      currentUser.mockResolvedValue({
        id: "user_new",
        primaryEmailAddress: { emailAddress: fifth, verification: { status: verified ? "verified" : "unverified" } },
      });
    };
    login(false);
    expect((await register()).status).toBe(403);
    login(true);
    expect((await register()).status).toBe(200);
    expect(await (await session(request())).json()).toMatchObject({ me: { id: "m-fifth" } });
    expect(await sql("select trip_id from trip_members where user_id = 'm-fifth'")).toEqual([]);
    expect((await register()).status).toBe(403);
  });

  const claim = () => updateProfile(profileRequest({ action: "claim" }));
  const invited = { sub: "user_robby", email: "robby@example.test" };
  const asInvited = () => {
    auth.mockResolvedValue({ userId: invited.sub, sessionId: "sess_invited" });
    currentUser.mockResolvedValue({ id: invited.sub, primaryEmailAddress: {
      emailAddress: " ROBBY@example.test ", verification: { status: "verified" },
    } });
  };

  it("opens the assigned PIN-only profile with its name and trips intact, even on simultaneous retries", async () => {
    asInvited();
    const hash = hashPin("13572468");
    await sql("update users set pin_hash = $1, name = 'R. Test' where id = 'm-robby'", [hash]);
    const memberships = () => sql("select * from trip_members where user_id='m-robby' order by trip_id");
    const before = await memberships();
    expect(before.some(row => row.trip_id === MAY_TRIP_ID)).toBe(true);
    await expect(requireReadyPage(next)).rejects.toThrow("/setup?next=" + encodeURIComponent(next));
    await expect(setupRedirectIfNeeded(next)).resolves.toBeUndefined();
    expect((await session(request())).status).toBe(401);
    expect(await (await readProfile(request())).json()).toMatchObject({ profile: null, unbound: [] });
    expect((await updateProfile(profileRequest({ action: "bind", userId: "m-robby", pin: "13572468" }))).status).toBe(410);
    expect((await updateProfile(profileRequest({ action: "claim", email: memberEmail }))).status).toBe(400);
    expect((await updateProfile(profileRequest({ action: "finish", name: "New" }))).status).toBe(401);
    for (const headers of [{ "sec-fetch-site": "cross-site" }, { "sec-purpose": "prefetch;prerender" }, { "next-router-prefetch": "1" }]) {
      const req = profileRequest({ action: "claim" });
      for (const [key, value] of Object.entries(headers)) req.headers.set(key, value);
      expect((await updateProfile(req)).status).toBe(403);
    }
    expect(await sql("select auth_sub,profile_ready_at from users where id='m-robby'")).toEqual([{auth_sub:null,profile_ready_at:null}]);
    const results = await Promise.all([claim(), claim()]);
    for (const response of results) expect(await response.json()).toEqual({ ready: true });
    const read = () => sql("select name, pin_hash, auth_sub, profile_ready_at::text from users where id='m-robby'");
    const rows = await read();
    expect(rows[0]).toMatchObject({ name: "R. Test", pin_hash: hash, auth_sub: invited.sub });
    expect((await claim()).status).toBe(200);
    expect(await read()).toEqual(rows);
    expect(await memberships()).toEqual(before);
    expect((await listTripsForUser("m-robby")).some(row => row.id === MAY_TRIP_ID)).toBe(true);
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow(next);
    expect(await requireReadyPage(next)).toMatchObject({ id: "m-robby", name: "R. Test" });
    expect(await (await session(request())).json()).toMatchObject({ me: { id: "m-robby" } });
  });

  it("rejects different Clerk users, reassignment of a verified address and duplicate mappings", async () => {
    asInvited();
    expect((await claim()).status).toBe(200);
    signIn(invited.email);
    expect((await claim()).status).toBe(403);
    asInvited();
    vi.stubEnv("ALLOWED_EMAILS","jarrod@example.test,robby@example.test,joel@example.test,sam@example.test");
    await expect(requireReadyPage(next)).rejects.toThrow("/closed");
    expect((await claim()).status).toBe(403);
    signIn(invited.email);
    expect((await claim()).status).toBe(403);
    vi.stubEnv("ALLOWED_EMAILS","jarrod@example.test,robby@example.test,ROBBY@example.test,sam@example.test");
    expect((await claim()).status).toBe(403);
  });

  it("denies a changed address on the same subject and slot", async () => {
    signIn(memberEmail);
    expect((await claim()).status).toBe(200);
    vi.stubEnv("ALLOWED_EMAILS", "jarrod@example.test,changed@example.test,robby@example.test,sam@example.test");
    signIn("changed@example.test");
    expect((await session(request())).status).toBe(403);
    expect((await claim()).status).toBe(403);
    expect(await sql("select auth_email from users where id='m-joel'")).toEqual([{ auth_email: memberEmail }]);
  });

  it("blocks a secondary address, inconsistent primary ID or a different session subject", async () => {
    signIn(memberEmail);
    const primary = {id:"p", emailAddress:memberEmail, verification:{status:"verified"}};
    for (const user of [
      { id: "user_joel", primaryEmailAddressId:"unknown", emailAddresses:[primary] },
      { id: "user_joel", primaryEmailAddressId:"other", primaryEmailAddress:primary },
      { id: "other", primaryEmailAddress:primary },
    ]) {
      currentUser.mockResolvedValue(user);
      expect((await claim()).status).toBe(403);
    }
  });

  it("rejects conflicting legacy owners, even when the old subject can still be found", async () => {
    signIn(memberEmail);
    await sql("update users set grok_sub='prior',profile_ready_at=now() where id='m-joel'");
    expect((await claim()).status).toBe(403);
    await sql("update users set grok_sub=null, grok_email='other@example.test' where id='m-joel'");
    expect((await claim()).status).toBe(403);
    await sql("update users set auth_sub='claimed',grok_sub='user_joel' where id='m-joel'");
    expect((await session(request())).status).toBe(403);
    expect((await claim()).status).toBe(403);
    await sql("update users set auth_sub='user_joel',auth_email=$1,grok_sub='prior' where id='m-joel'", [memberEmail]);
    expect((await session(request())).status).toBe(200);
    await sql("update users set grok_sub='user_joel' where id='m-sam'");
    expect((await session(request())).status).toBe(403);
  });

  it("completes a matching partial account and never adds a removed membership", async () => {
    signIn(memberEmail);
    await sql("update users set auth_sub='user_joel',auth_email=$1 where id='m-joel'", [memberEmail]);
    await sql("delete from trip_members where user_id='m-joel' and trip_id=$1", [MAY_TRIP_ID]);
    expect((await claim()).status).toBe(200);
    expect((await session(request())).status).toBe(200);
    expect(await getTripMembership(MAY_TRIP_ID, "m-joel")).toBeFalsy();
  });

  it("serializes competing identities and prevents cross-profile subject reuse", async () => {
    const result = await Promise.allSettled([invited, { ...invited, sub:"other" }].map(claimAssignedProfile));
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(result.filter(r => r.status === "rejected")).toHaveLength(1);
    await sql("update users set grok_sub='duplicate' where id='m-sam'");
    await expect(claimAssignedProfile({sub:"duplicate",email:memberEmail})).rejects.toMatchObject({status:403});
  });

  it("preserves a private trip invitation through sign-in and requires explicit acceptance", async () => {
    const { token } = await createInvite(MAY_TRIP_ID, {id:"m-jarrod",name:"Owner"});
    const ctx = {params:Promise.resolve({token})};
    auth.mockResolvedValue({userId:null,sessionId:null});
    expect((await invitePreview(request(), ctx)).status).toBe(401);
    signIn(memberEmail);
    await sql("delete from trip_members where user_id='m-joel' and trip_id=$1", [MAY_TRIP_ID]);
    expect((await invitePreview(request(), ctx)).status).toBe(401);
    expect((await claim()).status).toBe(200);
    expect((await invitePreview(request(), ctx)).status).toBe(200);
    expect(await getTripMembership(MAY_TRIP_ID,"m-joel")).toBeFalsy();
    expect((await joinTrip(profileRequest({}), ctx)).status).toBe(200);
    expect(await getTripMembership(MAY_TRIP_ID,"m-joel")).toBeTruthy();
  });
});
