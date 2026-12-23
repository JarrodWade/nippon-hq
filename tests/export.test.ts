import { beforeAll, describe, expect, it } from "vitest";
import { GET as exportTrip } from "../src/app/api/export/route";
import { sql } from "../src/lib/db";
import { openTestSession, readHeaders } from "./helpers";

describe("trip export", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps the trip backup and omits pin_hash", async () => {
    const cookie = await openTestSession("Jarrod");
    const hashes = await sql<{ pin_hash: string | null }>("select pin_hash from users where pin_hash is not null");
    expect(hashes.length).toBeGreaterThan(0);

    const response = await exportTrip(
      new Request("http://local/api/export", { headers: readHeaders(cookie) }),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("pin_hash");
    for (const row of hashes) {
      if (row.pin_hash) expect(text).not.toContain(row.pin_hash);
    }

    const body = JSON.parse(text) as {
      tripId: string;
      members: { id: string; name: string }[];
      cities: { name: string }[];
    };
    expect(body.tripId).toBe("trip-nippon-v3");
    expect(body.members.some((member) => member.name === "Jarrod")).toBe(true);
    expect(body.members.every((member) => !("pin_hash" in member))).toBe(true);
    expect(body.cities.some((city) => city.name === "Sapporo")).toBe(true);
  });
});
