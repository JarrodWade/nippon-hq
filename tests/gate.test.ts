import { beforeAll, describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as expenses } from "../src/app/api/expenses/route";
import { GET as trips } from "../src/app/api/trips/route";
import { GET as profile } from "../src/app/api/profile/route";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

describe("Clerk identity gate", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stays locked without a signed-in person", async () => {
    const response = await bootstrap(new Request("http://local/api/bootstrap"));
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toEqual({ error: "Locked" });
  });

  it("opens trip data for a bound profile", async () => {
    const cookie = await openTestSession("Jarrod");
    const open = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    expect(open.status).toBe(200);

    const list = await expenses(new Request("http://local/api/expenses", { headers: readHeaders(cookie) }));
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(Array.isArray(listed.expenses)).toBe(true);

    const mine = await trips(new Request("http://local/api/trips", { headers: readHeaders(cookie) }));
    expect(mine.status).toBe(200);
  });

  it("refuses an API key as a trip member", async () => {
    const response = await profile(
      new Request("http://local/api/profile", {
        headers: mutateHeaders("nhq_test_sub="),
      }),
    );
    expect(response.status).toBe(401);
  });
});
