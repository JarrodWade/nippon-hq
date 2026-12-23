import { recommendationPatchSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { deleteRecommendation, updateRecommendation } from "@/lib/store";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = recommendationPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid idea", 400);
    const recommendation = await updateRecommendation(id, parsed.data, session.member?.id ?? null);
    if (!recommendation) return error("Idea not found", 404);
    return json({ recommendation });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async () => {
    const { id } = await ctx.params;
    const ok = await deleteRecommendation(id);
    if (!ok) return error("Idea not found", 404);
    return json({ ok: true });
  });
}
