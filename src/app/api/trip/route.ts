import { tripPatchSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { patchTrip } from "@/lib/plan";

export async function PATCH(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = tripPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid trip", 400);
    const { value, changeId } = await patchTrip(parsed.data, { name: session.member?.name ?? null, via: "app" });
    return json({ trip: value, changeId });
  });
}
