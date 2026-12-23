import { flightCreateSchema } from "@/lib/contract";
import { error, issue, json, readJson, withSession } from "@/lib/http";
import { createFlight } from "@/lib/flights";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = flightCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const { value, changeId } = await createFlight(parsed.data, { name: session.member?.name ?? null, via: "app" });
    return json({ flight: value, changeId });
  });
}
