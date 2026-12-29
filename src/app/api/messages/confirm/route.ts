import { recordAiOutcome } from "@/lib/ai-health";
import { z } from "zod";
import { confirmAssistantChange } from "@/lib/assistant";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = z.object({ messageId: z.string(), actionId: z.string() }).strict().safeParse(await readJson(request, 1024));
    if (!parsed.success) return error("Choose a change to confirm.", 400);
    try {
      await confirmAssistantChange(parsed.data.messageId, parsed.data.actionId);
    } catch (err) {
      recordAiOutcome("chat", "blocked", { reviewed: true, confirmed: false, hasReceipt: false });
      throw err;
    }
    recordAiOutcome("chat", "ok", { reviewed: true, confirmed: true, hasReceipt: true });
    return json({ ok: true });
  });
}
