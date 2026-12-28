import { beforeAll, describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as getProfile, POST as postProfile } from "../src/app/api/profile/route";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

describe("profile temperature unit", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("persists weather only for the signed in profile, even on a shared trip", async () => {
    const owner = await openTestSession("Jarrod");
    const friend = await openTestSession("Joel");
    const state = async (cookie:string) => (await bootstrap(new Request("http://local/api/bootstrap", {headers: readHeaders(cookie)}))).json();
    const change = (journeyWeather: unknown) => postProfile(new Request("http://local/api/profile", {
      method:"POST", headers:mutateHeaders(owner), body: JSON.stringify({action:"journeyWeather", journeyWeather, userId:"m-joel"}),
    }));
    expect((await state(owner)).weather).toEqual({enabled:true,unit:"c"});
    expect((await change("false")).status).toBe(400);
    expect((await change(false)).status).toBe(200);
    expect((await state(owner)).weather.enabled).toBe(false);
    const other = await state(friend);
    expect(other.weather.enabled).toBe(true);
    expect(JSON.stringify(other.members)).not.toContain("journeyWeather");
    expect((await change(true)).status).toBe(200);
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

});
