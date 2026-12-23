import { ChangeConflict, undoChange } from "@/lib/changes";
import { undoBodySchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const id = Number((await ctx.params).id);
    if (!Number.isSafeInteger(id) || id < 1) return error("Change not found", 404);
    const parsed = undoBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid undo", 400);
    try {
      return json({ changeId: await undoChange(id, session.member?.name ?? null, parsed.data.force ?? false) });
    } catch (err) {
      if (err instanceof ChangeConflict) return json({ error: err.message, conflict: true, names: err.names }, 409);
      throw err;
    }
  });
}
