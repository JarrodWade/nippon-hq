import { assistantTurn } from "./assistant";
import type { ChatMessage } from "./contract";
import { insertMessage } from "./store";

export type AssistantTurnInput = {
  text: string;
  me: string;
  members: string[];
  sessionHash: string;
  imageId: string | null;
  imageMime: string | null;
  timeZone?: string;
  here?: { latitude: number; longitude: number } | null;
};

/** Runs the assistant and always stores a reply so chat does not stay pending. */
export async function finishAssistantReply(input: AssistantTurnInput): Promise<ChatMessage> {
  try {
    const reply = await assistantTurn(input);
    return insertMessage({
      authorId: null,
      role: "assistant",
      text: reply.text,
      expenseId: reply.expenseId,
      actions: reply.actions,
      isDemo: reply.isDemo,
    });
  } catch {
    return insertMessage({
      authorId: null,
      role: "assistant",
      text: "The assistant couldn't reach Grok. Try again in a moment.",
    });
  }
}
