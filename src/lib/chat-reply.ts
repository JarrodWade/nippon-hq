import { assistantTurn } from "./assistant";
import { compactPrivateChat, rememberFactsFromText } from "./chat-memory";
import { transaction } from "./db";
import { currentTripId, currentUser } from "./trip-context";
import { failChatTurn, insertMessage, listMessages } from "./store";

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

export async function finishAssistantReply(input: AssistantTurnInput) {
  try {
    const reply = await assistantTurn(input);
    await transaction(async (q) => {
      const claimed = await q(
        `update chat_messages set turn_status = 'completed', progress_stage = null
         where trip_id = $1 and thread_user_id = $2 and request_id = $3
           and turn_status = 'pending' and reply_deadline > clock_timestamp() returning id`,
        [currentTripId(), currentUser().id, input.requestId],
      );
      if (!claimed.length) throw new Error("Chat turn expired");
      await insertMessage({ requestId: input.requestId, authorId: null, role: "assistant", ...reply });
    });
    await rememberFactsFromText(input.text);
    await compactPrivateChat(await listMessages(), input.sessionHash);
  } catch {
    // Independent of inserting another message, including when that insert failed.
    await failChatTurn(input.requestId);
    await rememberFactsFromText(input.text).catch(() => undefined);
  }
}
