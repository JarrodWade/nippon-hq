import { voteBodySchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { voteRecommendation } from "@/lib/store";

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const { id } = await ctx.params;
    const parsed = voteBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid vote", 400);
    const recommendation = await voteRecommendation(id, session.member.id, parsed.data.vote);
    if (!recommendation) return error("Idea not found", 404);
    return json({ recommendation });
  });
}
