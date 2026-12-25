import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as finishProfile } from "../src/app/api/profile/route";
import { GET as readProfile } from "../src/app/api/profile/route";
import { DELETE as clearPhoto, POST as savePhoto } from "../src/app/api/profile/photo/route";
import { GET as readPhoto } from "../src/app/api/profile-photos/[id]/route";
import { GET as signOut } from "../src/app/api/sign-out/route";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

describe("profile photos", () => {
  it("keeps a saved picture after renaming and refresh", async () => {
    const cookie = await openTestSession("Jarrod");
    const bytes = await readFile("public/avatars/joel.jpg");
    const form = new FormData();
    form.set("file", new File([bytes], "joel.jpg", { type: "image/jpeg" }));
    const saved = await savePhoto(
      new Request("http://local/api/profile/photo", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(saved.status).toBe(200);

    const renamed = await finishProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "finish", name: "J-Rod" }),
      }),
    );
    expect(renamed.status).toBe(200);

    const profile = await readProfile(new Request("http://local/api/profile", { headers: readHeaders(cookie) }));
    expect(profile.status).toBe(200);
    const body = (await profile.json()) as { profile: { id: string; name: string; hasPhoto: boolean } };
    expect(body.profile.name).toBe("J-Rod");
    expect(body.profile.hasPhoto).toBe(true);

    const photo = await readPhoto(new Request(`http://local/api/profile-photos/${body.profile.id}`, { headers: readHeaders(cookie) }), {
      params: Promise.resolve({ id: body.profile.id }),
    });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");

    const boot = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: readHeaders(cookie, "trip-nippon-v3") }),
    );
    expect(boot.status).toBe(200);
    const trip = (await boot.json()) as { me: { name: string; photoUrl: string | null }; members: { id: string; photoUrl: string | null }[] };
    expect(trip.me.name).toBe("J-Rod");
    expect(trip.me.photoUrl).toBe(`/api/profile-photos/${body.profile.id}`);
    expect(trip.members.find((member) => member.id === body.profile.id)?.photoUrl).toBe(`/api/profile-photos/${body.profile.id}`);

    await finishProfile(
      new Request("http://local/api/profile", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ action: "finish", name: "Jarrod" }),
      }),
    );
    await clearPhoto(
      new Request("http://local/api/profile/photo", {
        method: "DELETE",
        headers: { "sec-fetch-site": "same-origin", cookie },
      }),
    );
  });

  it("sends a local sign-out back to the entry screen", async () => {
    const response = await signOut(new Request("http://local/api/sign-out"));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://local/sign-out");
  });
});
