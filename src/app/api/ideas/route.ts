import { ideaCreateSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { createIdea } from "@/lib/plan";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = ideaCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const { value, changeId } = await createIdea(parsed.data, { name: session.member?.name ?? null, via: "app" });
    return json({ idea: value, changeId });
  });
}
