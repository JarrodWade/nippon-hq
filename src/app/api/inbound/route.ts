import { scheduleDocumentExtraction } from "@/lib/document-extract";
import { getForwardingAddress } from "@/lib/forward-address";
import { error, json, readJson, withSession } from "@/lib/http";
import {
  approvePendingMail,
  approvePendingMailBatch,
  discardPendingMail,
  listPendingMailFor,
  pullReceivedMailQuietly,
} from "@/lib/inbound-mail";
import { listProfileEmails } from "@/lib/profile";
import { listTripsForUser } from "@/lib/trips";

export const maxDuration = 300;

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    await pullReceivedMailQuietly();
    return json({
      forwardingAddress: await getForwardingAddress(),
      emails: await listProfileEmails(session.member.id),
      pending: await listPendingMailFor(session.member.id),
      unmatched: [],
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

    // Old clients cannot triage mail with no verified owner.
    if (body.assignId !== undefined) return error("That email is not waiting", 404);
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
      await discardPendingMail(body.discardId.trim(), session.member.id);
      return json({ ok: true, pending: await listPendingMailFor(session.member.id) });
    }
    return error("Pick an email to approve or discard", 400);
  });
}
