import { sql, transaction } from "./db";

// Use the authenticated profile ID. A trip owner or matching display name
// does not inherit the extra headroom for repeated import testing.
function personalLimits(userId?: string | null) {
  return userId === "m-jarrod" ? { hourly: 60, daily: 160 } : { hourly: 30, daily: 80 };
}

const APP_DAILY_CAP = 400;
const LLM_LOCK = 87231402;

/** Google checks share the table under this name, and are left out of the Grok count. */
const GOOGLE_ROWS = "google-places";
const GOOGLE_SUGGEST_ROWS = "google-suggest";
/** 30 a day stays inside the 1,000 free Text Search calls a month. */
const GOOGLE_DAILY_CAP = 30;
const GOOGLE_USER_DAILY_CAP = 10;
/** Typeahead is cheaper and fires as someone types, so it has its own daily cap. */
const GOOGLE_SUGGEST_DAILY_CAP = 200;
const GOOGLE_SUGGEST_USER_DAILY_CAP = 40;

export const LLM_LIMIT_MESSAGE = "The assistant is at its call limit for now. Try again later.";
export const GOOGLE_LIMIT_MESSAGE = "Google checks are used up for today.";

function ago(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

/** Every paid xAI request takes one unit first. False means the cap is reached and the call must not happen. */
export async function reserveLlmCall(sessionHash: string, userId?: string | null): Promise<boolean> {
  const limits = personalLimits(userId);
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [LLM_LOCK]);
    const session = await q<{ n: string }>(
      "select count(*)::text as n from llm_usage where session_hash = $1 and used_at > $2",
      [sessionHash, ago(1)],
    );
    const app = await q<{ n: string }>(
      "select count(*)::text as n from llm_usage where session_hash not in ($1, $2) and used_at > $3",
      [GOOGLE_ROWS, GOOGLE_SUGGEST_ROWS, ago(24)],
    );
    if (Number(session[0]?.n ?? 0) >= limits.hourly || Number(app[0]?.n ?? 0) >= APP_DAILY_CAP) return false;
    if (userId) {
      const user = await q<{ n: string }>(
        "select count(*)::text as n from llm_usage where user_id = $1 and session_hash not in ($2, $3) and used_at > $4",
        [userId, GOOGLE_ROWS, GOOGLE_SUGGEST_ROWS, ago(24)],
      );
      if (Number(user[0]?.n ?? 0) >= limits.daily) return false;
    }
    await q("insert into llm_usage (session_hash, user_id) values ($1, $2)", [sessionHash, userId ?? null]);
    return true;
  });
}

export async function reserveGoogleCall(userId?: string | null): Promise<boolean> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [LLM_LOCK]);
    const used = await q<{ n: string }>(
      "select count(*)::text as n from llm_usage where session_hash = $1 and used_at > $2",
      [GOOGLE_ROWS, ago(24)],
    );
    if (Number(used[0]?.n ?? 0) >= GOOGLE_DAILY_CAP) return false;
    if (userId) {
      const user = await q<{ n: string }>(
        "select count(*)::text as n from llm_usage where session_hash = $1 and user_id = $2 and used_at > $3",
        [GOOGLE_ROWS, userId, ago(24)],
      );
      if (Number(user[0]?.n ?? 0) >= GOOGLE_USER_DAILY_CAP) return false;
    }
    await q("insert into llm_usage (session_hash, user_id) values ($1, $2)", [GOOGLE_ROWS, userId ?? null]);
    return true;
  });
}

export async function reserveGoogleSuggestCall(userId?: string | null): Promise<boolean> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [LLM_LOCK]);
    const used = await q<{ n: string }>(
      "select count(*)::text as n from llm_usage where session_hash = $1 and used_at > $2",
      [GOOGLE_SUGGEST_ROWS, ago(24)],
    );
    if (Number(used[0]?.n ?? 0) >= GOOGLE_SUGGEST_DAILY_CAP) return false;
    if (userId) {
      const user = await q<{ n: string }>(
        "select count(*)::text as n from llm_usage where session_hash = $1 and user_id = $2 and used_at > $3",
        [GOOGLE_SUGGEST_ROWS, userId, ago(24)],
      );
      if (Number(user[0]?.n ?? 0) >= GOOGLE_SUGGEST_USER_DAILY_CAP) return false;
    }
    await q("insert into llm_usage (session_hash, user_id) values ($1, $2)", [GOOGLE_SUGGEST_ROWS, userId ?? null]);
    return true;
  });
}

/** Per-person reservations across assistant and import activity. */
export async function personalLlmUsage(userId: string) {
  const [row] = await sql<{ used: number }>(
    "select count(*)::int as used from llm_usage where user_id = $1 and session_hash not in ($2, $3) and used_at > $4",
    [userId, GOOGLE_ROWS, GOOGLE_SUGGEST_ROWS, ago(24)],
  );
  return { used: row.used, limit: personalLimits(userId).daily };
}
