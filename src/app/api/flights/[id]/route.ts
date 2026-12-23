import { flightPatchSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { deleteFlight, updateFlight } from "@/lib/flights";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = flightPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const done = await updateFlight(id, parsed.data, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("Flight not found", 404);
    return json({ flight: done.value, changeId: done.changeId });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const done = await deleteFlight(id, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("Flight not found", 404);
    return json({ ok: true, changeId: done.changeId });
  });
}
