import type { ChatAction } from "./contract";
import { sql, transaction } from "./db";
import { currentTripId, currentUser } from "./trip-context";

/** Only the weather tool owns this transient stage. */
export async function setWeatherProgress(requestId: string, active: boolean) {
  await sql(
    `update chat_messages set progress_stage = $4
     where trip_id = $1 and thread_user_id = $2 and request_id = $3
       and turn_status = 'pending' and reply_deadline > clock_timestamp()
       and ($4::text is not null or progress_stage = 'weather')`,
    [currentTripId(), currentUser().id, requestId, active ? "weather" : null],
  );
}

/** Commit tool effects and their recovery information together. A stale worker
 * must roll back even when the deadline passed during the tool call. */
export function runTurnWrite<T extends { actions?: ChatAction[]; action?: ChatAction; expenseId?: string | null }>(
  requestId: string,
  run: () => Promise<T>,
  memory = false,
) {
  return transaction(async (q) => {
    const result = await run();
    const actions = result.actions ?? (result.action ? [result.action] : []);
    const receipt = actions.length || result.expenseId || memory ? [{ actions, expenseId: result.expenseId }] : [];
    const rows = await q(
      `update chat_messages set tool_results = tool_results || $4::jsonb,
         progress_stage = case when $5 then 'updated' else progress_stage end
       where trip_id = $1 and thread_user_id = $2 and request_id = $3
         and turn_status = 'pending' and reply_deadline > clock_timestamp() returning id`,
      [currentTripId(), currentUser().id, requestId, JSON.stringify(receipt), actions.some((a) => a.kind === "undo-change")],
    );
    if (!rows.length) throw new Error("Chat turn expired");
    return result;
  });
}
