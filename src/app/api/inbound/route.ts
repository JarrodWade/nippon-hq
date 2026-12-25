import {
  approvePendingMail,
  assignUnmatchedMailFor,
  discardPendingMail,
  discardUnmatchedMailFor,
  listPendingMailFor,
  listUnmatchedMailFor,
  pullReceivedMailQuietly,
} from "@/lib/inbound-mail";
import { getForwardingAddress } from "@/lib/forward-address";
import { error, json, readJson, withSession, withTrip } from "@/lib/http";
import { listProfileEmails } from "@/lib/profile";
import { currentTripId } from "@/lib/trip-context";
import { listTripsForUser } from "@/lib/trips";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    await pullReceivedMailQuietly();
    const tripHeader = request.headers.get("x-nippon-trip") ?? "";
    return json({
      forwardingAddress: await getForwardingAddress(),
      emails: await listProfileEmails(session.member.id),
      pending: await listPendingMailFor(session.member.id),
      unmatched: tripHeader ? await listUnmatchedMailFor(tripHeader, session.member.id) : [],
      trips: await listTripsForUser(session.member.id),
    });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const body = (await readJson(request)) as {
      assignId?: unknown;
      approveId?: unknown;
      tripId?: unknown;
      discardId?: unknown;
    };
    if (typeof body.approveId === "string" && body.approveId.trim()) {
      const tripId = typeof body.tripId === "string" ? body.tripId.trim() : "";
      if (!tripId) return error("Pick a trip for that email", 400);
      await approvePendingMail(body.approveId.trim(), tripId, session.member);
      return json({ ok: true, pending: await listPendingMailFor(session.member.id) });
    }
    if (typeof body.discardId === "string" && body.discardId.trim()) {
      const pending = await listPendingMailFor(session.member.id);
      if (pending.some((mail) => mail.id === body.discardId)) {
        await discardPendingMail(body.discardId.trim(), session.member.id);
        return json({ ok: true, pending: await listPendingMailFor(session.member.id) });
      }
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
