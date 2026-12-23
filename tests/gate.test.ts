import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as expenses } from "../src/app/api/expenses/route";
import { clearSessionCookie, sessionCookie, unlockIsPin } from "../src/lib/auth";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

describe("password gate", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stays locked without a session", async () => {
    const response = await bootstrap(new Request("http://local/api/bootstrap"));
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toEqual({ error: "Locked" });
  });

  it("rejects a wrong password and accepts the real one", async () => {
    const bad = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: "nope" }),
      }),
    );
    expect(bad.status).toBe(401);

    const good = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    expect(good.status).toBe(200);
    const setCookie = good.headers.get("set-cookie") ?? "";
    expect(setCookie.startsWith("nhq_session=")).toBe(true);
    expect(setCookie.includes("Secure")).toBe(false);
    const cookie = cookieFrom(good);
    expect(cookie.startsWith("nhq_session=")).toBe(true);

    const https = await unlock(
      new Request("https://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    expect(https.headers.get("set-cookie") ?? "").toContain("Secure");


    const open = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: { cookie } }),
    );
    expect(open.status).toBe(200);

    const list = await expenses(new Request("http://local/api/expenses", { headers: { cookie } }));
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(Array.isArray(listed.expenses)).toBe(true);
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

  it("uses the number pad only for an 8-digit secret", async () => {
    const previous = process.env.ADMIN_PASSWORD;
    for (const [secret, isPin] of [["40718263", true], ["4071", false], ["4071826a", false], ["407182639", false]] as const) {
      process.env.ADMIN_PASSWORD = secret;
      expect(unlockIsPin()).toBe(isPin);
    }
    process.env.ADMIN_PASSWORD = "40718263";
    const attempt = (password: string) =>
      unlock(
        new Request("http://local/api/unlock", {
          method: "POST",
          headers: mutateHeaders(),
          body: JSON.stringify({ password }),
        }),
      );
    const wrong = await attempt("40718264");
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: "Wrong PIN" });
    expect((await attempt("40718263")).status).toBe(200);
    process.env.ADMIN_PASSWORD = previous;
  });

  it("refuses unlock when setup is unfinished", async () => {
    const previous = process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD;
    const response = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: "anything" }),
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Setup isn't finished" });
    process.env.ADMIN_PASSWORD = previous;
  });
});
