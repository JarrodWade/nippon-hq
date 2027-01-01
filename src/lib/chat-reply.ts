import { queueReview } from "./quality-queue";
import { assistantTurn } from "./assistant";
import { compactPrivateChat } from "./chat-memory";
import type { LiveChat } from "./chat-stream";
import { activeThread } from "./chat-turn";
import { ChatTiming } from "./chat-timing";
import { transaction } from "./db";
import { currentTripId, currentUser } from "./trip-context";
import { failChatTurn, insertMessage } from "./store";

export type AssistantTurnInput = {
  requestId: string;
  text: string;
  me: string;
  members: string[];
  sessionHash: string;
  userId?: string | null;
  imageId: string | null;
  imageMime: string | null;
  timeZone?: string;
  here?: { latitude: number; longitude: number } | null;
};

export async function finishAssistantReply(input: AssistantTurnInput, timing: ChatTiming, settled: () => void, live?: LiveChat) {
  let committed = false;
  let guide = false;
  let reply: Awaited<ReturnType<typeof assistantTurn>> | undefined;
  try {
    const result = await assistantTurn(input, timing, live);
    reply = result;
    guide = result.actions.some(action => action.kind === "field-guide");
    const commitStart = performance.now();
    await transaction(async (q) => {
      const claimed = await q(
        `update chat_messages set turn_status = 'completed', progress_stage = null
         where trip_id = $1 and thread_user_id = $2 and request_id = $3
           and turn_status = 'pending' and reply_deadline > clock_timestamp() and ${activeThread} returning id`,
        [currentTripId(), currentUser().id, input.requestId],
      );
      if (!claimed.length) throw new Error("Chat turn expired");
      await insertMessage({ requestId: input.requestId, authorId: null, role: "assistant", ...result });
    });
    committed = true;
    timing.record("commit", commitStart);
  } catch {
    live?.({ type: "reset" });
    // Independent of inserting another message, including when that insert failed.
    await failChatTurn(input.requestId);
  } finally {
    settled();
    timing.report(committed, input.requestId, reply);
  }
  if (committed && !guide) {
    const context = timing.reviewContext();
    if (context && !input.imageId && !input.here && !reply?.isDemo && !reply?.expenseId) {
      await queueReview(currentUser().id, currentTripId(), input.requestId, context);
    }
    await compactPrivateChat(input.sessionHash);
  }
}
