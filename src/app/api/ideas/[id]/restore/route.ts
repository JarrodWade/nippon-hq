import { error, json, withTrip } from "@/lib/http";
import { restoreIdea } from "@/lib/plan";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const done = await restoreIdea(id, { name: session.member?.name ?? null, via: "undo" });
    if (!done) return error("Activity not found", 404);
    return json({ idea: done.value, changeId: done.changeId });
  });
}
