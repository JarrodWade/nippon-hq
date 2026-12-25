import { tripCreateSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { listPendingMailFor, pullReceivedMailQuietly } from "@/lib/inbound-mail";
import { createTrip, listTripCardsForUser } from "@/lib/trips";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    await pullReceivedMailQuietly();
    return json({
      trips: await listTripCardsForUser(session.member.id),
      me: session.member,
      pendingMail: await listPendingMailFor(session.member.id),
    });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const parsed = tripCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(parsed.error.issues[0]?.path[0] === "name" ? "Enter a trip name of up to 80 characters" : "Check the trip dates", 400);
    return json({ trip: await createTrip(session.member, parsed.data) });
  });
}
