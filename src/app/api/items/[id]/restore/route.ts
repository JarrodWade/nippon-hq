import { error, json, withSession } from "@/lib/http";
import { restoreItem } from "@/lib/store";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async () => {
    const { id } = await ctx.params;
    const item = await restoreItem(id);
    if (!item) return error("Item not found", 404);
    return json({ item });
  });
}
