import { scheduleDocumentExtraction } from "@/lib/document-extract";
import { getForwardingAddress } from "@/lib/forward-address";
import { error, json, readJson, withSession, withTrip } from "@/lib/http";
import {
  approvePendingMail,
  approvePendingMailBatch,
  assignUnmatchedMailFor,
  discardPendingMail,
  discardUnmatchedMailFor,
  listPendingMailFor,
  listUnmatchedMailFor,
  pullReceivedMailQuietly,
} from "@/lib/inbound-mail";
import { listProfileEmails } from "@/lib/profile";
import { currentTripId } from "@/lib/trip-context";
import { listTripsForUser } from "@/lib/trips";

export const maxDuration = 300;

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
      approveIds?: unknown;
      tripId?: unknown;
      discardId?: unknown;
    };

    if (Array.isArray(body.approveIds) && body.approveIds.length > 0) {
      const tripId = typeof body.tripId === "string" ? body.tripId.trim() : "";
      if (!tripId) return error("Pick a trip for those emails", 400);
      const ids = body.approveIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
      if (ids.length === 0) return error("Pick at least one email to approve", 400);
      const placed = await approvePendingMailBatch(ids, tripId, session.member);
      scheduleDocumentExtraction(
        { tripId: placed.tripId, user: session.member, role: placed.role },
        placed.documentIds,
        { sessionHash: session.tokenHash, userId: session.member.id },
      );
      return json({
        ok: true,
        tripId: placed.tripId,
        documentIds: placed.documentIds,
        extracting: placed.documentIds.length > 0,
        pending: await listPendingMailFor(session.member.id),
      });
    }

    if (typeof body.approveId === "string" && body.approveId.trim()) {
      const tripId = typeof body.tripId === "string" ? body.tripId.trim() : "";
      if (!tripId) return error("Pick a trip for that email", 400);
      const placed = await approvePendingMail(body.approveId.trim(), tripId, session.member);
      scheduleDocumentExtraction(
        { tripId: placed.tripId, user: session.member, role: placed.role },
        placed.documentIds,
        { sessionHash: session.tokenHash, userId: session.member.id },
      );
      return json({
        ok: true,
        tripId: placed.tripId,
        documentIds: placed.documentIds,
        extracting: placed.documentIds.length > 0,
        pending: await listPendingMailFor(session.member.id),
      });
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
      const placed = await assignUnmatchedMailFor(assignId, tripId, tripSession.member, viewingTripId);
      scheduleDocumentExtraction(
        { tripId: placed.tripId, user: tripSession.member, role: placed.role },
        placed.documentIds,
        { sessionHash: tripSession.tokenHash, userId: tripSession.member.id },
      );
      return json({
        ok: true,
        tripId: placed.tripId,
        documentIds: placed.documentIds,
        extracting: placed.documentIds.length > 0,
        unmatched: await listUnmatchedMailFor(viewingTripId, tripSession.member.id),
      });
    });
  });
}
