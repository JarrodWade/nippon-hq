import { beforeAll, describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as trips } from "../src/app/api/trips/route";
import { POST as signIn } from "../src/app/api/sign-in/route";
import { ALLOWED_EMAILS, emailIsAllowed } from "../src/lib/allowlist";
import { mutateHeaders, openTestSession, readHeaders, strangerCookie } from "./helpers";
import { sql } from "../src/lib/db";

describe("allowlist backstop", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("reads the four addresses from the one allowlist variable", () => {
    expect(ALLOWED_EMAILS).toHaveLength(4);
    expect(emailIsAllowed(ALLOWED_EMAILS[0])).toBe(true);
    expect(emailIsAllowed("stranger@example.com")).toBe(false);
  });

  it("refuses trip data for a signed-in email that is not allowlisted", async () => {
    await openTestSession("Jarrod");
    const cookie = strangerCookie();
    const boot = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    expect(boot.status).toBe(403);
    expect(await boot.json()).toEqual({ error: "Closed" });

    const list = await trips(new Request("http://local/api/trips", { headers: readHeaders(cookie) }));
    expect(list.status).toBe(403);
    expect(await list.json()).toEqual({ error: "Closed" });
  });

  it("rate-limits sign-in starts without storing a client address", async () => {
    await sql("delete from unlock_attempts where client_key = $1", ["signin"]);
    const fillers = Array.from({ length: 40 }, () => "('signin', false)").join(",");
    await sql(`insert into unlock_attempts (client_key, success) values ${fillers}`);
    const blocked = await signIn(
      new Request("http://local/api/sign-in", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ email: ALLOWED_EMAILS[0] }),
      }),
    );
    expect(blocked.status).toBe(429);
    const keys = await sql<{ client_key: string }>(
      "select distinct client_key from unlock_attempts where client_key = $1",
      ["signin"],
    );
    expect(keys.map((row) => row.client_key)).toEqual(["signin"]);
  });
});
