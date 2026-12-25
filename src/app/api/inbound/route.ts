import {
  assignUnmatchedMailFor,
  discardUnmatchedMailFor,
  listUnmatchedMailFor,
} from "@/lib/inbound-mail";
import { getForwardingAddress, normalizeEmailAddress } from "@/lib/forward-address";
import { error, json, readJson, withSession, withTrip } from "@/lib/http";
import { sendConfirmEmail } from "@/lib/resend-send";
import { currentTripId } from "@/lib/trip-context";
import { getUserEmailState, setUserEmail } from "@/lib/users";

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const email = await getUserEmailState(session.member.id);
    return json({
      forwardingAddress: await getForwardingAddress(),
      memberEmail: email.email,
      memberEmailVerified: email.verified,
      unmatched: await listUnmatchedMailFor(currentTripId(), session.member.id),
    });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const body = (await readJson(request)) as {
      assignId?: unknown;
      tripId?: unknown;
      discardId?: unknown;
      memberEmail?: unknown;
    };
    if (typeof body.memberEmail === "string") {
      const email = body.memberEmail.trim() ? normalizeEmailAddress(body.memberEmail) : null;
      if (body.memberEmail.trim() && !email) return error("Enter the email you forward from", 400);
      const saved = await setUserEmail(session.member.id, email);
      if (saved.token && saved.email) {
        const origin = new URL(request.url).origin;
        await sendConfirmEmail(saved.email, `${origin}/verify-email/${saved.token}`);
      }
      return json({ memberEmail: saved.email, memberEmailVerified: saved.verified });
    }
    return withTrip(request, { mutate: true }, async (tripSession) => {
      if (!tripSession.member) return error("Locked", 401);
      const viewingTripId = currentTripId();
      if (typeof body.discardId === "string" && body.discardId.trim()) {
        await discardUnmatchedMailFor(body.discardId.trim(), viewingTripId, tripSession.member.id);
        return json({ ok: true, unmatched: await listUnmatchedMailFor(viewingTripId, tripSession.member.id) });
      }
      const assignId = typeof body.assignId === "string" ? body.assignId.trim() : "";
      const tripId = typeof body.tripId === "string" ? body.tripId.trim() : "";
      if (!assignId || !tripId) return error("Pick a trip for that email", 400);
      await assignUnmatchedMailFor(assignId, tripId, tripSession.member, viewingTripId);
      return json({ ok: true, unmatched: await listUnmatchedMailFor(viewingTripId, tripSession.member.id) });
    });
  });
}
