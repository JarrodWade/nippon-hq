import { timetableBudget } from "@/lib/ekispert";
import { personalEstimates } from "@/lib/transit-store";
import { hasLegacyToken } from "@/lib/notes-tokens";
import type { Bootstrap } from "@/lib/contract";
import { json, withTrip } from "@/lib/http";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { ensureWelcome, googleConfigured, listMembers, llmConfigured, trackerConfigured } from "@/lib/store";
import { getForwardingAddress } from "@/lib/forward-address";
import { listPendingMailFor, listUnmatchedMailFor, pullReceivedMailQuietly } from "@/lib/inbound-mail";
import { currentTripId } from "@/lib/trip-context";
import { listTripDocuments } from "@/lib/trip-documents";
import { getUserEmailState } from "@/lib/users";

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
    await pullReceivedMailQuietly();
    await ensureWelcome();
    const body: Bootstrap = {
      trip: await getTrip(),
      members: await listMembers(),
      me: session.member,
      cities: await listCities(),
      stays: await listStays(),
      ideas: await listIdeas(session.member?.id ?? null),
      flights: await listFlights(),
      trains: await listTrains(),
      documents: await listTripDocuments(),
      forwardingAddress: await getForwardingAddress(),
      memberEmail: session.member ? (await getUserEmailState(session.member.id)).email : null,
      memberEmailVerified: session.member ? (await getUserEmailState(session.member.id)).verified : false,
      unmatchedMail: session.member ? await listUnmatchedMailFor(currentTripId(), session.member.id) : [],
      pendingMail: session.member ? await listPendingMailFor(session.member.id) : [],
      status: {
        llm: llmConfigured() ? "live" : "demo",
        legacyTrackerToken: session.member ? await hasLegacyToken() : false,
        tracker: (await trackerConfigured(session.member?.id ?? null)) ? "live" : "test",
        google: googleConfigured() ? "live" : "off",
      },
    };
    body.transit = { enabled: timetableBudget() > 0, estimates: await personalEstimates(body) };
    return json(body);
  });
}
