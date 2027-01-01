import { sql } from "./db";
import type { ChatTiming } from "./chat-timing";

export async function setConsent(userId: string, enabled: boolean) {
  if (enabled) {
    await sql("insert into quality_consent(user_id) values ($1) on conflict do nothing", [userId]);
  } else {
    // Cascades to pending and scored rows. An in-flight worker can only UPDATE.
    await sql("delete from quality_consent where user_id=$1", [userId]);
  }
}

export async function consentFor(userId: string) {
  return !!(await sql("select 1 from quality_consent where user_id=$1", [userId])).length;
}

// Runs only after the answer has been committed and the client notified.
// No message text is copied. Request IDs are scoped to the member and trip.
export async function queueReview(
  userId: string,
  trip: string,
  requestId: string,
  context: NonNullable<ReturnType<ChatTiming["reviewContext"]>>,
) {
  try {
    await sql(
      `insert into quality_reviews(message_id,user_id,context)
      select a.id, c.user_id, $4::jsonb from quality_consent c
      join chat_messages u on u.thread_user_id=c.user_id and u.created_at>=c.since
      join chat_messages a using (trip_id,thread_user_id,request_id)
      where c.user_id=$1 and u.trip_id=$2 and u.request_id=$3 and u.author_id=c.user_id
        and u.role='user' and u.turn_status='completed' and a.role='assistant'
        and u.image_id is null and a.image_id is null and a.expense_id is null
        and not a.is_demo and not u.is_demo
        and a.tool_results->0->'photoReview' is null and a.tool_results->0->'ticketDraft' is null
      on conflict do nothing`,
      [userId, trip, requestId, JSON.stringify(context)],
    );
  } catch {
    /* Quality checks must never affect chat. */
  }
}
