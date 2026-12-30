import { z } from "zod";
import { error, json, readJson, withTrip } from "@/lib/http";
import { setTransitVisibility } from "@/lib/transit-store";

const body = z.object({ showTransit: z.boolean() }).strict();

export async function PUT(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const input = body.safeParse(await readJson(request, 256));
    if (!input.success) return error("Choose whether to show transit.", 400);
    const saved = await setTransitVisibility(input.data.showTransit);
    return saved ? json(saved) : error("Trip not found", 404);
  });
}
