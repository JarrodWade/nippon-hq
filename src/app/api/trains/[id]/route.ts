import { trainPatchSchema } from "@/lib/contract";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { deleteTrain, updateTrain } from "@/lib/trains";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = trainPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const done = await updateTrain(id, parsed.data, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("Train not found", 404);
    return json({ train: done.value, changeId: done.changeId });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const done = await deleteTrain(id, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("Train not found", 404);
    return json({ ok: true, changeId: done.changeId });
  });
}
