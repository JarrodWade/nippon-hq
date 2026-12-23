import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as expenses } from "../src/app/api/expenses/route";
import { GET as trips } from "../src/app/api/trips/route";
import { clearSessionCookie, sessionCookie } from "../src/lib/auth";
import { cookieFrom, mutateHeaders, openTestSession, TEST_PIN } from "./helpers";

describe("personal PIN gate", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stays locked without a session", async () => {
    const response = await bootstrap(new Request("http://local/api/bootstrap"));
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toEqual({ error: "Locked" });
  });

  it("rejects a wrong PIN and accepts a claimed name", async () => {
    await openTestSession("Jarrod", TEST_PIN);
    const bad = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Jarrod", pin: "00000000" }),
      }),
    );
    expect(bad.status).toBe(401);

    const good = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Jarrod", pin: TEST_PIN }),
      }),
    );
    expect(good.status).toBe(200);
    const setCookie = good.headers.get("set-cookie") ?? "";
    expect(setCookie.startsWith("nhq_session=")).toBe(true);
    expect(setCookie.includes("Secure")).toBe(false);
    const cookie = cookieFrom(good);

    const https = await unlock(
      new Request("https://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Jarrod", pin: TEST_PIN }),
      }),
    );
    expect(https.headers.get("set-cookie") ?? "").toContain("Secure");

    const open = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie, "x-nippon-trip": "trip-nippon-v3" } }),
    );
    expect(open.status).toBe(200);

    const list = await expenses(new Request("http://local/api/expenses", { headers: { cookie, "x-nippon-trip": "trip-nippon-v3" } }));
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(Array.isArray(listed.expenses)).toBe(true);

    const mine = await trips(new Request("http://local/api/trips", { headers: { cookie, "x-nippon-trip": "trip-nippon-v3" } }));
    expect(mine.status).toBe(200);
  });

  it("sets Secure on the published app even when the host omits x-forwarded-proto", () => {
    const previousAppId = process.env.CURSOR_APP_ID;
    process.env.CURSOR_APP_ID = "published-app";
    const request = new Request("http://local/api/unlock");
    expect(sessionCookie("token", request)).toContain("Secure");
    expect(clearSessionCookie(request)).toContain("Secure");
    if (previousAppId === undefined) delete process.env.CURSOR_APP_ID;
    else process.env.CURSOR_APP_ID = previousAppId;
  });
});
