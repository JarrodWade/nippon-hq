import { expect, it } from "vitest";
import { GET } from "../src/app/api/ai-health/route";
import type { reviewPacket } from "../src/lib/ai-review";
import { sql } from "../src/lib/db";
import { openTestSession } from "./helpers";

it("dry-runs a private four-stop session through the actual review endpoint and skips seen work", async () => {
  const cookie = await openTestSession();
  const now = Date.now();
  const packet = async (): Promise<ReturnType<typeof reviewPacket>> => {
    const response = await GET(
      new Request("https://local/api/ai-health?review=1&page=0", {
        headers: { cookie },
      }),
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
    return response.json();
  };
  const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  for (const [index, minutes] of [48, 43, 5].entries()) {
    const event = {
      kind: "outcome",
      feature: "selection",
      status: "ok",
      at: new Date(now - minutes * 60000).toISOString(),
      traceId: ids[index],
      evidence: {
        saveIntent: true,
        hasReceipt: true,
        requested: 4,
        selected: index ? 3 : 4,
        saved: index ? 3 : 1,
        existing: index ? 1 : 0,
      },
    };
    await sql("insert into ai_health_events(event) values ($1::jsonb)", [JSON.stringify(event)]);
  }
  const first = await packet();
  expect(first).toMatchObject({ version: 1, nextPage: null, idleMinutes: 30 });
  expect(first.items).toHaveLength(3);
  const turns = first.items.filter((i) => "events" in i);
  expect(turns.map((t) => t.events?.[0].check.observable)).toEqual(["pass", "concern"]);
  expect(turns.every((t) => t.events?.[0].check.semantic === "abstain")).toBe(true);
  expect(first.items.find((i) => i.kind === "session")).toMatchObject({
    turns: 2,
    recentTurns: turns.map((t) => t.id).reverse(),
    chains: [],
    signals: expect.arrayContaining(["save-receipt", "check-partial-save"]),
  });
  const seen = new Map(first.items.map((i) => [i.id, now + i.ttlHours * 3600000]));
  expect([...seen.values()].every((expiry) => expiry > now && expiry <= now + 14 * 86400000)).toBe(true);
  expect((await packet()).items.filter((i) => !seen.has(i.id))).toEqual([]);
  for (const id of ids) expect(JSON.stringify(first)).not.toContain(id);
});
