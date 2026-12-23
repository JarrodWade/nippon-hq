import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as find } from "../src/app/api/places/find/route";
import { POST as google } from "../src/app/api/places/google/route";
import { POST as messages } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { listCities } from "../src/lib/plan";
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

const cited = "https://example.com/garaku";
const uncited = "https://evil.example/not-cited";

function findPayload() {
  return {
    places: [
      {
        name: "Soup Curry Garaku",
        localName: "GARAKU",
        area: "Susukino",
        category: "food",
        why: "Cited soup curry.",
        solo: { verdict: "good", basis: "none", note: "no source" },
        group: { verdict: "good", basis: "stated", note: "The guide says groups fit." },
        sources: [
          { title: "Guide", url: cited },
          { title: "Made up", url: uncited },
        ],
      },
      {
        name: "No source shop",
        localName: null,
        area: "Odori",
        category: "food",
        why: "Should drop.",
        solo: { verdict: "unknown", basis: "none", note: "" },
        group: { verdict: "unknown", basis: "none", note: "" },
        sources: [{ title: "Missing", url: uncited }],
      },
    ],
  };
}

describe("place finder and Google lookup", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("returns 401 without a session and 403 without same-origin", async () => {
    const locked = await find(
      new Request("http://local/api/places/find", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ query: "ramen" }),
      }),
    );
    expect(locked.status).toBe(401);
    const cookie = await sessionCookie();
    const forbidden = await find(
      new Request("http://local/api/places/find", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ query: "ramen" }),
      }),
    );
    expect(forbidden.status).toBe(403);
  });

  it("returns labelled Sapporo samples when no xAI key is set", async () => {
    delete process.env.XAI_API_KEY;
    const cookie = await sessionCookie();
    const response = await find(
      new Request("http://local/api/places/find", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ query: "ramen" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.isDemo).toBe(true);
    expect(body.places.length).toBeGreaterThanOrEqual(2);
    expect(body.places.every((place: { name: string }) => place.name.startsWith("Sample:"))).toBe(true);
  });

  it("drops uncited sources, hides coordinates, and never writes the lookup", async () => {
    const stub = await listen((_req, res) => {
      json(res, 200, completed([messageOutput(JSON.stringify(findPayload()), [{ url: cited }])], [cited]));
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const sapporo = (await listCities()).find((city) => city.name === "Sapporo")!;
    const logs: string[] = [];
    const original = console.log;
    const originalError = console.error;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    console.error = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    const beforeIdeas = await sql<{ n: string }>("select count(*)::text as n from ideas");
    const beforeChat = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    const response = await find(
      new Request("http://local/api/places/find", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({
          query: "soup curry",
          cityId: sapporo.id,
          here: { latitude: 43.06123, longitude: 141.35456 },
          party: "solo",
        }),
      }),
    );
    console.log = original;
    console.error = originalError;
    expect(response.status).toBe(200);
    const body = await response.json();
    const dumped = JSON.stringify(body);
    expect(dumped).not.toContain("43.06");
    expect(dumped).not.toContain("141.35");
    expect(logs.join("\n")).not.toContain("43.06");
    expect(body.places).toHaveLength(1);
    expect(body.places[0].sources).toEqual([{ title: "Guide", url: cited }]);
    expect(body.places[0].solo).toEqual({ verdict: "unknown", basis: "none", note: "no source" });
    expect(body.places[0].tabelogUrl).toContain("tabelog.com/rstLst/?sw=");
    expect(body.places[0].googleMapsUrl).toContain("google.com/maps/search/?api=1&query=");
    const request = JSON.parse(stub.requests[0]!.body) as {
      store: boolean;
      tools: { type: string; filters?: { excluded_domains: string[] } }[];
      text: { format: { type: string } };
      input: { content?: string }[];
    };
    expect(request.store).toBe(false);
    expect(request.text.format.type).toBe("json_schema");
    expect(request.tools[0]?.filters?.excluded_domains).toContain("tabelog.com");
    expect(JSON.stringify(request.input)).toContain("43.06");
    expect(JSON.stringify(request.input)).toContain("141.35");
    const afterIdeas = await sql<{ n: string }>("select count(*)::text as n from ideas");
    const afterChat = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    expect(afterIdeas[0]?.n).toBe(beforeIdeas[0]?.n);
    expect(afterChat[0]?.n).toBe(beforeChat[0]?.n);
    const stored = await sql<{ blob: string }>(
      "select coalesce(string_agg(text, ' '), '') as blob from chat_messages",
    );
    expect(stored[0]?.blob ?? "").not.toContain("43.06");
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  it("returns 404 when the Google key is unset", async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    const cookie = await sessionCookie();
    const response = await google(
      new Request("http://local/api/places/google", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ name: "Garaku" }),
      }),
    );
    expect(response.status).toBe(404);
  });

  it("keeps Google fields out of the database and out of Grok", async () => {
    const googleStub = await listen((_req, res) => {
      json(res, 200, {
        places: [
          {
            id: "ChIJ-test",
            displayName: { text: "Garaku" },
            googleMapsUri: "https://maps.google.com/?cid=1",
            rating: 4.7,
            userRatingCount: 1200,
            priceRange: { startPrice: { currencyCode: "JPY", units: "1000" }, endPrice: { currencyCode: "JPY", units: "2000" } },
            currentOpeningHours: { openNow: true },
            goodForGroups: true,
            reservable: false,
            reviewSummary: {
              text: { text: "UNIQUE_GOOGLE_REVIEW_TEXT" },
              disclosureText: { text: "Summarized with Gemini" },
              reviewsUri: "https://maps.google.com/reviews",
              flagContentUri: "https://maps.google.com/flag",
            },
          },
        ],
      });
    });
    const xai = await listen((_req, res) => {
      json(res, 200, completed([messageOutput("Noted.")]));
    });
    process.env.GOOGLE_PLACES_API_KEY = "google-test-key";
    process.env.GOOGLE_PLACES_URL = googleStub.url;
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = xai.url;
    const cookie = await sessionCookie();
    const looked = await google(
      new Request("http://local/api/places/google", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ name: "Garaku", area: "Sapporo" }),
      }),
    );
    expect(looked.status).toBe(200);
    expect(looked.headers.get("cache-control")).toBe("no-store");
    const place = (await looked.json()).place as { reviewSummary: { text: string }; rating: number };
    expect(place.rating).toBe(4.7);
    expect(place.reviewSummary.text).toBe("UNIQUE_GOOGLE_REVIEW_TEXT");
    expect(googleStub.requests[0]?.headers["x-goog-api-key"]).toBe("google-test-key");
    expect(googleStub.requests[0]?.headers["x-goog-fieldmask"]).toContain("places.reviewSummary");
    const sent = JSON.parse(googleStub.requests[0]!.body) as { pageSize: number };
    expect(sent.pageSize).toBe(1);

    const form = new FormData();
    form.set("text", "hello");
    await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(xai.requests[0]?.body ?? "").not.toContain("UNIQUE_GOOGLE_REVIEW_TEXT");
    const tables = await sql<{ blob: string }>(`
      select concat_ws(' ',
        (select coalesce(string_agg(payload::text, ' '), '') from expenses),
        (select coalesce(string_agg(text, ' '), '') from chat_messages),
        (select coalesce(string_agg(notes, ' '), '') from ideas),
        (select coalesce(string_agg(notes, ' '), '') from stays),
        (select coalesce(string_agg(summary, ' '), '') from change_sets)
      ) as blob
    `);
    expect(tables[0]?.blob ?? "").not.toContain("UNIQUE_GOOGLE_REVIEW_TEXT");
    expect(tables[0]?.blob ?? "").not.toContain("ChIJ-test");

    await closeServer(googleStub.server);
    await closeServer(xai.server);
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_URL;
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  it("does not let Google rows use up Grok's budget", async () => {
    for (let i = 0; i < 30; i += 1) {
      await sql("insert into llm_usage (session_hash) values ('google-places')");
    }
    const stub = await listen((_req, res) => {
      json(res, 200, completed([messageOutput("Still here.")]));
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "hello");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    expect((await posted.json()).messages[1].text).toBe("Still here.");
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
