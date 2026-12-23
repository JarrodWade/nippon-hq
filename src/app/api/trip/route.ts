import { tripPatchSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { patchTrip } from "@/lib/store";

export async function PATCH(request: Request) {
  return withSession(request, { mutate: true }, async () => {
    const parsed = tripPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid trip", 400);
    return json({ trip: await patchTrip(parsed.data) });
  });
}
