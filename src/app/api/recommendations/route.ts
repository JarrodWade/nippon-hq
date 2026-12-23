import { recommendationCreateSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { createRecommendation, listRecommendations } from "@/lib/store";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) =>
    json({ recommendations: await listRecommendations(session.member?.id ?? null) }),
  );
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = recommendationCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid idea", 400);
    return json({ recommendation: await createRecommendation(parsed.data, session.member?.name ?? null) });
  });
}
