import {
  assignUnmatchedMailFor,
  discardUnmatchedMailFor,
  listUnmatchedMailFor,
} from "@/lib/inbound-mail";
import { getForwardingAddress, normalizeEmailAddress } from "@/lib/forward-address";
import { error, json, readJson, withSession } from "@/lib/http";
import { getUserEmail, setUserEmail } from "@/lib/users";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    return json({
      forwardingAddress: await getForwardingAddress(),
      memberEmail: await getUserEmail(session.member.id),
      unmatched: await listUnmatchedMailFor(session.member.id),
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
      return json({ memberEmail: await setUserEmail(session.member.id, email) });
    }
    if (typeof body.discardId === "string" && body.discardId.trim()) {
      await discardUnmatchedMailFor(body.discardId.trim(), session.member.id);
      return json({ ok: true, unmatched: await listUnmatchedMailFor(session.member.id) });
    }
    const assignId = typeof body.assignId === "string" ? body.assignId.trim() : "";
    const tripId = typeof body.tripId === "string" ? body.tripId.trim() : "";
    if (!assignId || !tripId) return error("Pick a trip for that email", 400);
    await assignUnmatchedMailFor(assignId, tripId, session.member);
    return json({ ok: true, unmatched: await listUnmatchedMailFor(session.member.id) });
  });
}
