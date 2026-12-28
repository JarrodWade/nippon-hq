import { placeSuggestQuerySchema, placeSuggestResponseSchema } from "@/lib/contract";
import { error, json, withSession } from "@/lib/http";
import { countries } from "@/lib/destination";
import { suggestPlaces } from "@/lib/places/suggest";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const params = new URL(request.url).searchParams;
    const country = params.get("country") ?? "JP";
    if (!countries.includes(country)) return error("Unknown destination", 400);
    const parsed = placeSuggestQuerySchema.safeParse({
      q: params.get("q") ?? "",
      city: params.get("city") || undefined,
    });
    if (!parsed.success) return error("Type 2 to 80 characters", 400);
    try {
      return json(placeSuggestResponseSchema.parse(await suggestPlaces(parsed.data.q, parsed.data.city, fetch, session.member.id, country)));
    } catch {
      return error("Place lookup isn't responding. Try again in a moment.", 502);
    }
  });
}
