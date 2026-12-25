import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as register } from "../src/app/api/register/route";
import { mutateHeaders } from "./helpers";

describe("retired PIN routes", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("does not create a session from a PIN unlock or register", async () => {
    const unlocked = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Jarrod", pin: "13572468" }),
      }),
    );
    expect(unlocked.status).toBe(410);
    expect(unlocked.headers.get("set-cookie")).toBeNull();

    const registered = await register(
      new Request("http://local/api/register", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: "Outsider", pin: "13572468" }),
      }),
    );
    expect(registered.status).toBe(410);
    expect(registered.headers.get("set-cookie")).toBeNull();
  });
});
