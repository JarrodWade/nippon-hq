import { beforeAll, describe, expect, it } from "vitest";
import { GET as suggest } from "../src/app/api/places/suggest/route";
import { POST as messages } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { activityMapLink, mapPoint, placeQuery } from "../src/lib/journey-places";
import { suggestPlaces } from "../src/lib/places/suggest";
import { openTestSession, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

async function sessionCookie(): Promise<string> {
  return openTestSession("Jarrod");
}

describe("place suggestions", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("returns Japan places and a Google Maps link", async () => {
    const stub = await listen((_req, res) => {
      json(res, 200, [
        {
          name: "Garaku",
          display_name: "Garaku, Sapporo, Japan",
          lat: "43.05", lon: "141.35",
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
    expect(mapPoint(found.results[0]!.mapsUrl)).toEqual({ latitude: 43.05, longitude: 141.35 });
    const { name: title, area, mapsUrl: mapUrl } = found.results[0]!;
    const link = activityMapLink({ title, area, mapUrl }, "Sapporo");
    expect(new URL(link!).searchParams.get("query")).toBe("Garaku Susukino, Sapporo");
    expect(placeQuery(title, area, "Sapporo", mapUrl)).toBe("43.05,141.35");
    expect(stub.requests[0]?.url).toContain("countrycodes=jp");
    expect(stub.requests[0]?.url).toContain("Sapporo");
    await closeServer(stub.server);
    delete process.env.NOMINATIM_URL;
  });

});
