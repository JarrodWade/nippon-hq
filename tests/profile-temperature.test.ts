import { beforeAll, describe, expect, it } from "vitest";
import { GET as getProfile, POST as postProfile } from "../src/app/api/profile/route";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

describe("profile temperature unit", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("defaults to Celsius and persists Fahrenheit on the profile", async () => {
    const cookie = await openTestSession("Jarrod");
    const first = await getProfile(new Request("http://local/api/profile", { headers: readHeaders(cookie) }));
    expect(first.status).toBe(200);
    const loaded = await first.json();
    expect(loaded.profile.temperatureUnit).toBe("c");

    const saved = await postProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "temperature", temperatureUnit: "f" }),
      }),
    );
    expect(saved.status).toBe(200);
    expect((await saved.json()).profile.temperatureUnit).toBe("f");

    const again = await getProfile(new Request("http://local/api/profile", { headers: readHeaders(cookie) }));
    expect((await again.json()).profile.temperatureUnit).toBe("f");

    const reset = await postProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "temperature", temperatureUnit: "c" }),
      }),
    );
    expect(reset.status).toBe(200);
  });

  it("rejects an unknown unit", async () => {
    const cookie = await openTestSession("Joel");
    const response = await postProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "temperature", temperatureUnit: "kelvin" }),
      }),
    );
    expect(response.status).toBe(400);
  });
});
