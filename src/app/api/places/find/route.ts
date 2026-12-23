import { placeFindBodySchema, placeFindResponseSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { findPlaces } from "@/lib/places/find";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = placeFindBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const body = placeFindResponseSchema.parse(await findPlaces(parsed.data, session.tokenHash));
    return json(body);
  });
}
