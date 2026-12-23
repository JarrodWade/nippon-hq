import { cityPatchSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { deleteCity, updateCity } from "@/lib/plan";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = cityPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const done = await updateCity(id, parsed.data, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("City not found", 404);
    return json({ city: done.value, changeId: done.changeId });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const done = await deleteCity(id, { name: session.member?.name ?? null, via: "app" });
    if (!done) return error("City not found", 404);
    return json({ ok: true, changeId: done.changeId });
  });
}
