import { googlePlaceBodySchema, googlePlaceResponseSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { lookupGooglePlace } from "@/lib/places/google";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const parsed = googlePlaceBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const result = await lookupGooglePlace(parsed.data, session.member.id);
    if (result.status !== 200) {
      return json(result.body, result.status, { "cache-control": "no-store" });
    }
    const body = googlePlaceResponseSchema.parse(result.body);
    return json(body, 200, { "cache-control": "no-store" });
  });
}
