import { beforeAll, describe, expect, it } from "vitest";
import { POST as find } from "../src/app/api/places/find/route";
import { POST as google } from "../src/app/api/places/google/route";
import { POST as messages } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { listCities } from "../src/lib/plan";
import { mutateHeaders, openTestSession, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

async function sessionCookie(): Promise<string> {
  return openTestSession("Jarrod");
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

});
