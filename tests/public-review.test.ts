import { beforeAll, describe, expect, it } from "vitest";
import { POST as register } from "../src/app/api/register/route";
import { POST as unlock } from "../src/app/api/unlock/route";
import { GET as claimGet, POST as claimPost } from "../src/app/api/claim/route";
import { GET as readProfile, POST as writeProfile } from "../src/app/api/profile/route";
import { ALLOWED_EMAILS } from "../src/lib/allowlist";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";
import { sql } from "../src/lib/db";

describe("public review gates", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("closes PIN register, unlock, and claim without email sign-in", async () => {
    const registered = await register(new Request("http://local/api/register", { method: "POST" }));
    expect(registered.status).toBe(410);
    const unlocked = await unlock(new Request("http://local/api/unlock", { method: "POST" }));
    expect(unlocked.status).toBe(410);
    const claimStatus = await claimGet();
    expect(claimStatus.status).toBe(410);
    const claimed = await claimPost(new Request("http://local/api/claim", { method: "POST" }));
    expect(claimed.status).toBe(410);
  });

  it("lets an allowlisted email claim only its own unbound profile", async () => {
    await sql("update users set auth_sub = null, grok_sub = null, profile_ready_at = null where id = $1", ["m-joel"]);
    const cookie = `nhq_test_sub=user:claim-joel; nhq_test_email=${ALLOWED_EMAILS[1]}`;
    const listed = await readProfile(new Request("http://local/api/profile", { headers: readHeaders(cookie) }));
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as { unbound: { id: string; name: string }[] };
    expect(body.unbound.map((row) => row.id)).toEqual(["m-joel"]);

    const stolen = await writeProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "bind", userId: "m-jarrod" }),
      }),
    );
    expect(stolen.status).toBe(403);

    const created = await writeProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "create", name: "Outsider" }),
      }),
    );
    expect(created.status).toBe(403);

    const bound = await writeProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "bind", userId: "m-joel" }),
      }),
    );
    expect(bound.status).toBe(200);
    await openTestSession("Joel");
  });
});
