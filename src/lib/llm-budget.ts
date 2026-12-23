import { transaction } from "./db";

const SESSION_HOURLY_CAP = 30;
const APP_DAILY_CAP = 400;
const LLM_LOCK = 87231402;

export const LLM_LIMIT_MESSAGE = "The assistant is at its call limit for now. Try again later.";

/** Every paid xAI request takes one unit first. False means the cap is reached and the call must not happen. */
export async function reserveLlmCall(sessionHash: string): Promise<boolean> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [LLM_LOCK]);
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const session = await q<{ n: string }>(
      "select count(*)::text as n from llm_usage where session_hash = $1 and used_at > $2",
      [sessionHash, hourAgo],
    );
    const app = await q<{ n: string }>("select count(*)::text as n from llm_usage where used_at > $1", [dayAgo]);
    if (Number(session[0]?.n ?? 0) >= SESSION_HOURLY_CAP || Number(app[0]?.n ?? 0) >= APP_DAILY_CAP) return false;
    await q("insert into llm_usage (session_hash) values ($1)", [sessionHash]);
    return true;
  });
}
