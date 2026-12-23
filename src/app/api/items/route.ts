import { itemCreateSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { createItem } from "@/lib/store";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = itemCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid item", 400);
    return json({ item: await createItem(parsed.data, session.member?.name ?? null) });
  });
}
