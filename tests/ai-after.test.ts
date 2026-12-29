import { afterEach, expect, it, vi } from "vitest";
import { sql } from "../src/lib/db";
import { currentTripId, runWithTrip } from "../src/lib/trip-context";
import { withAiPilot, readAiEvents, recordAiOutcome, afterAiResponse } from "../src/lib/ai-health";

const jobs = vi.hoisted(() => [] as Array<() => Promise<void>>);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => jobs.push(work),
}));

afterEach(() => vi.unstubAllEnvs());

it("defers review and persistence past response and restores both trip and pilot contexts", async () => {
  await sql("delete from ai_health_events");
  vi.stubEnv("PGLITE_MEMORY", "1");
  vi.stubEnv("VITEST", "false");
  const member = { id: "m-jarrod", name: "Fixture" };
  const pilot = { member, tokenHash: "synthetic" };
  const friend = { member: { id: "m-joel", name: "Fixture" }, tokenHash: "other" };
  const observed: string[] = [];
  for (const account of [pilot, friend]) {
    await withAiPilot(account, () =>
      runWithTrip(
        {
          user: account.member,
          tripId: "synthetic-trip",
          role: "member",
        },
        async () => {
          recordAiOutcome("import", "ok", { proposal: true }, "synthetic-id");
          await afterAiResponse(async () => {
            observed.push(currentTripId());
            recordAiOutcome("import", "ok", { reviewed: true }, "synthetic-id");
          });
        },
      ),
    );
  }
  expect(observed).toEqual([]);
  expect(await readAiEvents(pilot)).toHaveLength(0);
  await withAiPilot(friend, async () => {
    while (jobs.length) await jobs.shift()!();
  });
  expect(observed).toEqual(["synthetic-trip"]);
  const events = await readAiEvents(pilot);
  expect(events).toHaveLength(2);
  expect(new Set(events.map((e) => e.traceId)).size).toBe(1);
  expect(new Set(events.map((e) => e.operationId)).size).toBe(1);
});
