import { ideaPatchSchema } from "@/lib/contract";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { deleteIdea, updateIdea } from "@/lib/plan";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = ideaPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    if (parsed.data.slotOrder && !parsed.data.expectedOrder) {
      return error("Refresh Journey before reordering activities.", 409);
    }
    const done = await updateIdea(id, parsed.data, { name: session.member?.name ?? null, via: "app" }, session.member?.id ?? null);
    if (!done) return error("Activity not found", 404);
    return json({ idea: done.value, changeId: done.changeId });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const done = await deleteIdea(id, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("Activity not found", 404);
    return json({ ok: true, changeId: done.changeId });
  });
}
