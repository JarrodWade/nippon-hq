import { describe, expect, it, vi } from "vitest";
import { runInvites } from "../scripts/clerk-invite-setup";
import { databaseTarget } from "../src/lib/database-target";
import { parseProfileEmails, profileIdForAllowlistedEmail } from "../src/lib/allowlist";

const legacy = "a@example.test,b@example.test,c@example.test,d@example.test";
const named = JSON.stringify({
  "m-sam": " D@example.test ",
  "m-robby": "c@example.test",
  "m-jarrod": "a@example.test",
  "m-joel": "b@example.test",
});

describe("deployment boundaries", () => {
  const env = { DATABASE_URL: "pool", DATABASE_URL_UNPOOLED: "direct" };
  it("never falls back to the shared pool or migration URL in previews", () => {
    const preview = { ...env, VERCEL_ENV: "preview" };
    expect(databaseTarget(preview)).toEqual({ url: "", migrationUrl: "", persistent: true });
    expect(databaseTarget({ ...preview, PREVIEW_DATABASE_URL: "isolated" }))
      .toEqual({ url: "isolated", migrationUrl: "isolated", persistent: true });
    for (const url of Object.values(env)) {
      expect(() => databaseTarget({ ...preview, PREVIEW_DATABASE_URL: url })).toThrow("isolated");
    }
  });
  it("keeps production on Postgres and tests in memory", () => {
    expect(databaseTarget({ ...env, VERCEL_ENV: "production" }))
      .toEqual({ url: "pool", migrationUrl: "direct", persistent: true });
    expect(databaseTarget({ ...env, VITEST: "true" })).toEqual({ url: "", migrationUrl: "", persistent: false });
  });
  it("maps profile IDs independently of JSON order and supports the existing four slots", () => {
    expect(parseProfileEmails(named)).toEqual(parseProfileEmails(legacy));
    vi.stubEnv("ALLOWED_EMAILS", named);
    try {
      expect(profileIdForAllowlistedEmail(" D@example.test ")).toBe("m-sam");
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it.each([legacy.replace("b@example.test", ""), legacy + ",extra@example.test", legacy.replace("b@", "A@"),
    named.replace("m-sam", "unknown"), "{}", "", "{", legacy.replace("a@", "a")])("rejects malformed profile configuration %s", raw => {
    expect(parseProfileEmails(raw)).toBeNull();
  });
});

describe("Clerk invitations", () => {
  const env = { CLERK_SECRET_KEY: "test", CLERK_INSTANCE_ID: "ins_test", ALLOWED_EMAILS: named };
  const instance = { get: async () => ({ id: "ins_test", environmentType: "production" }) };
  it("defaults to a local dry run and validates targets before contacting Clerk", async () => {
    const client = vi.fn();
    await runInvites(env, [], client);
    await expect(runInvites(env, ["--send", "bad-id"], client)).rejects.toThrow("profile IDs");
    await expect(runInvites({ ...env, CLERK_INSTANCE_ID: "" }, ["--send"], client)).rejects.toThrow("CLERK_INSTANCE_ID");
    await expect(runInvites({ ...env, NIPPON_APP_ORIGIN: "https://invalid.test" }, ["--send"], client)).rejects.toThrow("ORIGIN");
    expect(client).not.toHaveBeenCalled();
  });
  it("refuses a different instance and reports partial delivery by ID", async () => {
    const createInvitation = vi.fn().mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce({});
    const client = () => ({ instance, invitations: { createInvitation } });
    await expect(runInvites({ ...env, CLERK_INSTANCE_ID: "wrong" }, ["--send"], client)).rejects.toThrow("different instance");
    expect(createInvitation).not.toHaveBeenCalled();
    await expect(runInvites(env, ["--send", "m-joel", "m-sam"], client)).rejects.toThrow(/for m-joel$/);
    expect(createInvitation).toHaveBeenCalledTimes(2);
    expect(createInvitation).toHaveBeenLastCalledWith({ emailAddress: "d@example.test", redirectUrl: "https://nipponhq.app/unlock", notify: true });
  });
});
