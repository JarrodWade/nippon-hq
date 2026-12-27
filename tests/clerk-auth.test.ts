import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as session } from "../src/app/api/session/route";
import { POST as updateProfile } from "../src/app/api/profile/route";
import { sql } from "../src/lib/db";
import { requireReadyPage, setupRedirectIfNeeded } from "../src/lib/page-access";
import { hashPin } from "../src/lib/pins";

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
  beforeEach(() => {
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
    expect(currentUser).not.toHaveBeenCalled();
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow(`/unlock?next=${encodeURIComponent(next)}`);
  });

  it.each([
    { email: "outsider@example.test", verified: true },
    { email: memberEmail, verified: false },
  ])("keeps $email (verified $verified) outside the app", async ({ email, verified }) => {
    signIn(email, verified);
    expect((await session(request())).status).toBe(403);
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow("/closed");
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

  it("keeps a completed legacy profile ready on claim and closes a mismatched binding", async () => {
    await sql("update users set grok_sub = 'legacy-test', profile_ready_at = now() where id = 'm-robby'");
    const signInAs = (email: string) => {
      auth.mockResolvedValue({ userId: "user_migrated", sessionId: "sess_migrated" });
      currentUser.mockResolvedValue({
        id: "user_migrated",
        primaryEmailAddress: { emailAddress: email, verification: { status: "verified" } },
      });
    };
    signInAs("robby@example.test");
    await expect(setupRedirectIfNeeded(next)).resolves.toBeUndefined();
    const bound = await updateProfile(profileRequest({ action: "bind", userId: "m-robby" }));
    expect(await bound.json()).toMatchObject({ profile: { ready: true, id: "m-robby" } });
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow(next);
    currentUser.mockClear();
    expect((await requireReadyPage(next)).id).toBe("m-robby");
    expect(currentUser).toHaveBeenCalledTimes(1);
    signInAs(memberEmail);
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow("/closed");
    await expect(requireReadyPage(next)).rejects.toThrow("/closed");
    expect((await session(request())).status).toBe(403);
  });

  it("uses an invited email and the existing PIN to complete setup on the original profile", async () => {
    signIn(memberEmail);
    await sql("update users set pin_hash = $1 where id = 'm-joel'", [hashPin("13572468")]);

    await expect(setupRedirectIfNeeded(next)).resolves.toBeUndefined();
    expect((await session(request())).status).toBe(401);
    const denied = await updateProfile(profileRequest({ action: "bind", userId: "m-joel", pin: "12345678" }));
    expect(denied.status).toBe(401);
    const bound = await updateProfile(profileRequest({ action: "bind", userId: "m-joel", pin: "13572468" }));
    expect(bound.status).toBe(200);
    expect((await session(request())).status).toBe(401);

    const finished = await updateProfile(profileRequest({ action: "finish", name: "Joel" }));
    expect(finished.status).toBe(200);
    const ready = await session(request());
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ me: { id: "m-joel", name: "Joel" } });
    await expect(setupRedirectIfNeeded(next)).rejects.toThrow(next);
  });
});
