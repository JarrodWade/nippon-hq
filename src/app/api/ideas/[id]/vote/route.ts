import { voteBodySchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { voteIdea } from "@/lib/plan";

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const { id } = await ctx.params;
    const parsed = voteBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid vote", 400);
    const done = await voteIdea(id, session.member, parsed.data.vote);
    if (!done) return error("Idea not found", 404);
    return json({ idea: done.value, changeId: done.changeId });
  });
}
