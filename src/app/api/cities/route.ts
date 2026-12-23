import { cityCreateSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { createCity } from "@/lib/plan";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = cityCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const { value, changeId } = await createCity(parsed.data, { name: session.member?.name ?? null, via: "app" });
    return json({ city: value, changeId });
  });
}
