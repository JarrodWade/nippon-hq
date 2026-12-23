import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { mutateHeaders, TEST_PASSWORD } from "./helpers";

describe("unlock throttle", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("does not let 50 parallel wrong passwords bypass the limit", async () => {
    const responses = await Promise.all(
      Array.from({ length: 50 }, () =>
        unlock(
          new Request("http://local/api/unlock", {
            method: "POST",
            headers: mutateHeaders(),
            body: JSON.stringify({ password: "wrong-password" }),
          }),
        ),
      ),
    );
    const statuses = responses.map((r) => r.status);
    const unauthorized = statuses.filter((s) => s === 401).length;
    const throttled = statuses.filter((s) => s === 429).length;
    expect(unauthorized + throttled).toBe(50);
    expect(unauthorized).toBeLessThanOrEqual(20);
    expect(throttled).toBeGreaterThan(0);
  });
});
