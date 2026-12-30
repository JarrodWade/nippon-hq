import { describe, expect, it } from "vitest";
import { GET as profile } from "../src/app/api/profile/route";
import { GET as preferences, POST as change } from "../src/app/api/messages/memory/route";
import { tripMemoryBrief } from "../src/lib/chat-memory";
import { sql } from "../src/lib/db";
import { currentTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

describe("Trip Preferences", () => {
  const endpoint = "http://local/api/messages/memory";
  const read = (cookie: string, trip = TEST_TRIP) =>
    preferences(new Request(endpoint, { headers: readHeaders(cookie, trip) }));
  const write = (cookie: string, body: object, trip = TEST_TRIP) =>
    change(new Request(endpoint, { method: "POST", headers: mutateHeaders(cookie, trip), body: JSON.stringify(body) }));

  it("retains shared notes, identifies the author and limits removal to author and owner", async () => {
    const owner = await openTestSession();
    const author = await openTestSession("Joel");
    const other = await openTestSession("Robby");
    const trip = await createTrip(currentTrip().user, { name: "Another trip", month: 3 });
    const fact = "We like quiet inns.";
    await sql(
      "insert into trip_memory (id, trip_id, fact, said_by, said_by_id) values ($1, $2, $3, 'Joel', 'm-joel')",
      ["legacy-note", TEST_TRIP, fact],
    );
    const response = await read(other);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(Object.keys(result)).toEqual(["memory"]);
    expect(result.memory).toMatchObject([{ fact, saidBy: "Joel", canRemove: false }]);
    expect(tripMemoryBrief(result.memory)).toContain("We like quiet inns. (Joel)");
    expect((await (await read(author)).json()).memory[0].canRemove).toBe(true);
    expect((await (await read(owner)).json()).memory[0].canRemove).toBe(true);
    expect(await (await read(owner, trip.id)).json()).toEqual({ memory: [] });
    expect((await read(other, trip.id)).status).toBe(404);
    const remove = { action: "remove", id: "legacy-note" };
    expect((await write(other, remove)).status).toBe(404);
    expect((await write(owner, remove, trip.id)).status).toBe(404);
    expect(await (await write(owner, remove)).json()).toEqual({ memory: [] });
    const shared = await (await write(author, { action: "share", fact, saidBy: "Other" })).json();
    expect(shared.memory).toMatchObject([{ fact, saidBy: "Joel", canRemove: true }]);
    expect(await (await write(author, { action: "remove", id: shared.memory[0].id })).json()).toEqual({ memory: [] });
  });

  it("reports only the signed-in profile's Grok requests for the last 24 hours", async () => {
    const first = await openTestSession();
    const second = await openTestSession("Joel");
    const endpoint = "http://local/api/profile?userId=m-joel";
    await sql(`insert into llm_usage(session_hash, user_id, used_at) values
      ('one', 'm-jarrod', now()), ('two', 'm-jarrod', now()),
      ('old', 'm-jarrod', now() - interval '25 hours'),
      ('google-places', 'm-jarrod', now()), ('google-suggest', 'm-jarrod', now()),
      ('other', 'm-joel', now())`);
    expect((await profile(new Request(endpoint))).status).toBe(401);
    const result = await profile(new Request(endpoint, { headers: { cookie: first } }));
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect((await result.json()).usage).toEqual({ used: 2, limit: 160 });
    const next = await profile(new Request(endpoint, { headers: { cookie: second } }));
    expect((await next.json()).usage).toEqual({ used: 1, limit: 80 });
    expect(await (await read(second)).json()).not.toHaveProperty("usage");
  });
});
