import { expect, it } from "vitest";
import { sql } from "../src/lib/db";
import { personalLlmUsage, reserveGoogleSuggestCall, reserveLlmCall } from "../src/lib/llm-budget";
import { openTestSession } from "./helpers";

it("doubles only the fixed personal allowance and still enforces the shared ceiling", async () => {
  await openTestSession();
  await openTestSession("Joel");
  const seed = (session: string, member: string, count: number, hours = 0) =>
    sql(`insert into llm_usage(session_hash, user_id, used_at)
         select $1, $2, now() - $4::int * interval '1 hour' from generate_series(1, $3::int)`,
      [session, member, count, hours]);

  for (const [member, hourly, daily] of [["m-jarrod", 60, 160], ["m-joel", 30, 80]] as const) {
    const session = "session-" + member;
    await seed(session, member, hourly - 1);
    expect(await reserveLlmCall(session, member)).toBe(true);
    expect(await reserveLlmCall(session, member)).toBe(false);
    await seed(session, member, daily - hourly - 1, 2);
    expect(await reserveLlmCall("second-" + member, member)).toBe(true);
    expect(await reserveLlmCall("third-" + member, member)).toBe(false);
    expect(await personalLlmUsage(member)).toEqual({ used: daily, limit: daily });
  }

  await seed("another", "m-joel", 160);
  expect(await reserveLlmCall("fresh", "m-robby")).toBe(false);
});

it("allows one traveler all 200 autocomplete requests while keeping the shared rolling cap", async () => {
  await openTestSession();
  const before = await personalLlmUsage("m-jarrod");
  await sql(`insert into llm_usage(session_hash, user_id, used_at)
    select 'google-suggest', 'm-jarrod', now() from generate_series(1, 199)`);
  expect(await reserveGoogleSuggestCall("m-jarrod")).toBe(true);
  expect(await reserveGoogleSuggestCall("m-jarrod")).toBe(false);
  expect(await reserveGoogleSuggestCall("m-joel")).toBe(false);
  expect(await personalLlmUsage("m-jarrod")).toEqual(before);
  await sql("update llm_usage set used_at = now() - interval '25 hours' where session_hash = 'google-suggest'");
  expect(await reserveGoogleSuggestCall("m-joel")).toBe(true);
});
