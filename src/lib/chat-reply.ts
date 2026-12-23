import { assistantTurn } from "./assistant";
import { compactPrivateChat, rememberFactsFromText } from "./chat-memory";
import type { ChatMessage } from "./contract";
import { insertMessage, listMessages } from "./store";

export type AssistantTurnInput = {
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

/** Runs the assistant and always stores a reply so chat does not stay pending. */
export async function finishAssistantReply(input: AssistantTurnInput): Promise<ChatMessage> {
  try {
    const reply = await assistantTurn(input);
    const stored = await insertMessage({
      authorId: null,
      role: "assistant",
      text: reply.text,
      expenseId: reply.expenseId,
      actions: reply.actions,
      isDemo: reply.isDemo,
    });
    await rememberFactsFromText(input.text);
    await compactPrivateChat(await listMessages(), input.sessionHash);
    return stored;
  } catch {
    const stored = await insertMessage({
      authorId: null,
      role: "assistant",
      text: "The assistant couldn't reach Grok. Try again in a moment.",
    });
    await rememberFactsFromText(input.text).catch(() => undefined);
    return stored;
  }
}
