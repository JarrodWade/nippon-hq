import { z } from "zod";
import { error, json, withSession } from "@/lib/http";
import { geocode } from "@/lib/weather/geocode";

const querySchema = z.string().trim().min(2).max(80);

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const parsed = querySchema.safeParse(new URL(request.url).searchParams.get("q") ?? "");
    if (!parsed.success) return error("Type 2 to 80 characters", 400);
    try {
      return json({ results: await geocode(parsed.data, fetch, z.string().regex(/^[A-Z]{2}$/).safeParse(new URL(request.url).searchParams.get("country")).data ?? "JP") });
    } catch {
      return error("City lookup isn't responding. Try again in a moment.", 502);
    }
  });
}
