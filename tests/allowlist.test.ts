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

});
