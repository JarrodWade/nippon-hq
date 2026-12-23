import { memberCreateSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { addMember, listMembers } from "@/lib/store";

export async function GET(request: Request) {
  return withSession(request, {}, async () => json({ members: await listMembers() }));
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async () => {
    const parsed = memberCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Name is required", 400);
    return json({ member: await addMember(parsed.data.name) });
  });
}
