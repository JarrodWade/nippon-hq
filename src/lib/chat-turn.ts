import type { ChatAction } from "./contract";
import { transaction } from "./db";
import { currentTripId, currentUser } from "./trip-context";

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
      `update chat_messages set tool_results = tool_results || $4::jsonb
       where trip_id = $1 and thread_user_id = $2 and request_id = $3
         and turn_status = 'pending' and reply_deadline > clock_timestamp() returning id`,
      [currentTripId(), currentUser().id, requestId, JSON.stringify(receipt)],
    );
    if (!rows.length) throw new Error("Chat turn expired");
    return result;
  });
}
