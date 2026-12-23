import { tripCreateSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { createTrip, listTripsForUser } from "@/lib/trips";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    return json({ trips: await listTripsForUser(session.member.id), me: session.member });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const parsed = tripCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Trip name is required", 400);
    return json({ trip: await createTrip(session.member, parsed.data) });
  });
}
