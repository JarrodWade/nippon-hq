import { z } from "zod";
import { manualEstimateSchema } from "@/lib/contract";
import { error, json, readJson, withTrip } from "@/lib/http";
import { currentTransfer, saveEstimate } from "@/lib/transit-store";

const body = z.object({ key: z.string().min(1).max(16000), estimate: manualEstimateSchema.nullable() }).strict();

export async function PUT(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const input = body.safeParse(await readJson(request, 20000));
    if (!input.success) return error("Check your travel minutes.", 400);
    const leg = await currentTransfer(input.data.key);
    if (!leg) return error("The journey changed. Refresh before saving.", 409);
    if (!await saveEstimate(leg, input.data.estimate)) return error("Check the timing for this connection.", 400);
    return json({ ok: true });
  });
}
