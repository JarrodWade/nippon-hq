import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { GET as suggest } from "../src/app/api/places/suggest/route";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { sql } from "../src/lib/db";
import { suggestPlaces } from "../src/lib/places/suggest";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

async function sessionCookie(): Promise<string> {
  const unlocked = await unlock(
    new Request("http://local/api/unlock", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ password: TEST_PASSWORD }),
    }),
  );
  const cookie = cookieFrom(unlocked);
  const created = await members(
    new Request("http://local/api/members", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ name: "Jarrod" }),
    }),
  );
  const member = (await created.json()).member as { id: string };
  await me(
    new Request("http://local/api/me", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ memberId: member.id }),
    }),
  );
  return cookie;
}

describe("place suggestions", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stays locked without a session", async () => {
    const response = await suggest(new Request("http://local/api/places/suggest?q=ramen"));
    expect(response.status).toBe(401);
  });

  it("returns Japan places and a Google Maps link", async () => {
    const stub = await listen((_req, res) => {
      json(res, 200, [
        {
          name: "Garaku",
          display_name: "Garaku, Sapporo, Japan",
          address: { suburb: "Susukino", city: "Sapporo" },
        },
      ]);
    });
    process.env.NOMINATIM_URL = stub.url;
    delete process.env.GOOGLE_PLACES_API_KEY;
    const found = await suggestPlaces("garaku", "Sapporo", fetch);
    expect(found.source).toBe("openstreetmap");
    expect(found.results[0]?.name).toBe("Garaku");
    expect(found.results[0]?.mapsUrl).toContain("google.com/maps");
    expect(stub.requests[0]?.url).toContain("countrycodes=jp");
    expect(stub.requests[0]?.url).toContain("Sapporo");
    await closeServer(stub.server);
    delete process.env.NOMINATIM_URL;
  });

  it("uses Google autocomplete when the key is set, and does not store the hits", async () => {
    const stub = await listen((_req, res) => {
      json(res, 200, {
        suggestions: [
          {
            placePrediction: {
              placeId: "ChIJ-garaku",
              structuredFormat: {
                mainText: { text: "Soup Curry Garaku" },
                secondaryText: { text: "Sapporo, Japan" },
              },
            },
          },
        ],
      });
    });
    process.env.GOOGLE_PLACES_API_KEY = "google-test-key";
    process.env.GOOGLE_PLACES_AUTOCOMPLETE_URL = stub.url;
    const cookie = await sessionCookie();
    const response = await suggest(
      new Request("http://local/api/places/suggest?q=garaku&city=Sapporo", { headers: { cookie } }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe("google");
    expect(body.results[0].name).toBe("Soup Curry Garaku");
    expect(body.results[0].mapsUrl).toContain("query_place_id=ChIJ-garaku");
    const stored = await sql<{ blob: string }>("select coalesce(string_agg(title, ' '), '') as blob from ideas");
    expect(stored[0]?.blob ?? "").not.toContain("Soup Curry Garaku");
    await closeServer(stub.server);
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_AUTOCOMPLETE_URL;
  });

  it("puts the trip, the group and a rounded location into the chat context without saving the location", async () => {
    const stub = await listen((_req, res, body) => {
      expect(body).toContain("People on the trip: Jarrod");
      expect(body).toContain("Cities:");
      expect(body).toContain("Hotels:");
      expect(body).toContain("Itinerary:");
      expect(body).toContain("43.06");
      expect(body).toContain("141.35");
      json(res, 200, completed([messageOutput("You are near Sapporo.")]));
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "What is near me?");
    form.set("latitude", "43.06");
    form.set("longitude", "141.35");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const stored = await sql<{ blob: string }>("select coalesce(string_agg(text, ' '), '') as blob from chat_messages");
    expect(stored[0]?.blob ?? "").not.toContain("43.06");
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
