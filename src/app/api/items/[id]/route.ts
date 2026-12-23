import { itemPatchSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { softDeleteItem, updateItem } from "@/lib/store";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = itemPatchSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid item", 400);
    const item = await updateItem(id, parsed.data, session.member?.name ?? null);
    if (!item) return error("Item not found", 404);
    return json({ item });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async () => {
    const { id } = await ctx.params;
    const item = await softDeleteItem(id);
    if (!item) return error("Item not found", 404);
    return json({ ok: true, item });
  });
}
