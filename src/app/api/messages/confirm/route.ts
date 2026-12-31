import { recordAiOutcome } from "@/lib/ai-health";
import { z } from "zod";
import { placeChoiceSchema } from "@/lib/contract";
import { confirmPlaces } from "@/lib/chat-places";
import { chatDates, confirmAssistantChange } from "@/lib/assistant";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = z.union([
      z.strictObject({ messageId: z.string(), actionId: z.string() }),
      placeChoiceSchema.extend({ messageId: z.string() }).strict(),
    ]).safeParse(await readJson(request, 1024));
    if (!parsed.success) return error("Choose a change to confirm.", 400);
    try {
      if ("selected" in parsed.data) {
        const { receipt, saved, skipped } = await confirmPlaces(parsed.data.messageId, parsed.data, chatDates);
        recordAiOutcome("selection", "ok", { reviewed: true, confirmed: true, hasReceipt: true,
          requested: parsed.data.selected.length, saved, skipped });
        return json({ ok: true, receipt });
      }
      await confirmAssistantChange(parsed.data.messageId, parsed.data.actionId);
    } catch (err) {
      if ("selected" in parsed.data) recordAiOutcome("selection", "failed",
        { reviewed: true, confirmed: false, hasReceipt: false, requested: parsed.data.selected.length });
      else recordAiOutcome("chat", "blocked", { reviewed: true, confirmed: false, hasReceipt: false });
      throw err;
    }
    recordAiOutcome("chat", "ok", { reviewed: true, confirmed: true, hasReceipt: true });
    return json({ ok: true });
  });
}
