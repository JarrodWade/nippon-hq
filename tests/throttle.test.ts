import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { sql } from "../src/lib/db";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

async function wrongUnlock() {
  return unlock(
    new Request("http://local/api/unlock", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ password: "wrong-password" }),
    }),
  );
}

describe("unlock throttle", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("still accepts the correct password after 50 wrong ones", async () => {
    for (let i = 0; i < 50; i += 1) {
      const response = await wrongUnlock();
      expect(response.status).toBe(401);
    }
    const good = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    expect(good.status).toBe(200);
    expect(cookieFrom(good).startsWith("nhq_session=")).toBe(true);
  });

  it("holds the global limit under parallel requests and stores no raw client address", async () => {
    await sql("delete from unlock_attempts");
    const fillers = Array.from({ length: 990 }, () => "('other-visitor', false)").join(",");
    await sql(`insert into unlock_attempts (client_key, success) values ${fillers}`);

    const responses = await Promise.all(Array.from({ length: 20 }, () => wrongUnlock()));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 401).length).toBe(10);
    expect(statuses.filter((s) => s === 429).length).toBe(10);

    const failed = await sql<{ n: string }>(
      "select count(*)::text as n from unlock_attempts where success = false",
    );
    expect(Number(failed[0]?.n ?? 0)).toBe(1000);

    const keys = await sql<{ client_key: string }>("select distinct client_key from unlock_attempts");
    expect(keys.some((row) => row.client_key.includes("."))).toBe(false);
  });

  it("stops one visitor without locking everyone else", async () => {
    await sql("delete from unlock_attempts");
    const noisy = () =>
      unlock(
        new Request("http://local/api/unlock", {
          method: "POST",
          headers: { ...mutateHeaders(), "x-forwarded-for": "203.0.113.9" },
          body: JSON.stringify({ password: "wrong-password" }),
        }),
      );
    for (let i = 0; i < 80; i += 1) {
      expect((await noisy()).status).toBe(401);
    }
    expect((await noisy()).status).toBe(429);
    const other = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: { ...mutateHeaders(), "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    expect(other.status).toBe(200);
  });
});
