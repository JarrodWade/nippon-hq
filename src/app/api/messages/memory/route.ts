import { z } from "zod";
import { listTripMemory, removeTripFact, shareTripFact } from "@/lib/chat-memory";
import { error, json, readJson, withTrip } from "@/lib/http";
import { personalLlmUsage } from "@/lib/llm-budget";
import { currentUser } from "@/lib/trip-context";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json({
    memory: await listTripMemory(),
    usage: await personalLlmUsage(currentUser().id),
  }));
}

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("share"), fact: z.string() }),
  z.object({ action: z.literal("remove"), id: z.string() }),
]);

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = change.safeParse(await readJson(request, 4096));
    if (!parsed.success) return error("Choose a note to share or remove.", 400);
    const input = parsed.data;
    return json({ memory: input.action === "share" ? await shareTripFact(input.fact) : await removeTripFact(input.id) });
  });
}
