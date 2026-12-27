import { z } from "zod";
import { confirmAssistantChange } from "@/lib/assistant";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = z.object({ messageId: z.string(), actionId: z.string() }).strict().safeParse(await readJson(request, 1024));
    if (!parsed.success) return error("Choose a change to confirm.", 400);
    await confirmAssistantChange(parsed.data.messageId, parsed.data.actionId);
    return json({ ok: true });
  });
}
