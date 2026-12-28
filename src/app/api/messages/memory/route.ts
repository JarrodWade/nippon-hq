import { z } from "zod";
import { listTripMemory, removeTripFact, shareTripFact } from "@/lib/chat-memory";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json({
    memory: await listTripMemory(),
  }));
}

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("share"), fact: z.string() }),
  z.object({ action: z.literal("remove"), id: z.string() }),
]);

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = change.safeParse(await readJson(request, 4096));
    if (!parsed.success) return error("Choose a preference to share or remove.", 400);
    const input = parsed.data;
    return json({ memory: input.action === "share" ? await shareTripFact(input.fact) : await removeTripFact(input.id) });
  });
}
