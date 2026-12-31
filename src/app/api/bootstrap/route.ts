import { timetableBudget } from "@/lib/ekispert";
import { personalTransit } from "@/lib/transit-store";
import { hasLegacyToken } from "@/lib/notes-tokens";
import type { Bootstrap } from "@/lib/contract";
import { json, withTrip } from "@/lib/http";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { listExpenses } from "@/lib/expenses";
import { tripRevision } from "@/lib/trip-revision";
import { googleConfigured, listMembers, llmConfigured, trackerConfigured } from "@/lib/store";
import { getForwardingAddress } from "@/lib/forward-address";
import { listPendingMailFor } from "@/lib/inbound-mail";
import { listTripDocuments } from "@/lib/trip-documents";
import { walletSummary } from "@/lib/wallet-tickets";
import { getUserEmailState } from "@/lib/users";

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
    // Webhooks and the inbox own mail retrieval. An idle trip does no provider work.
    const sync = request.headers.get("x-nippon-sync");
    const revision = sync ? await tripRevision() : undefined;
    if (revision && sync === revision) return json({ unchanged: true });
    const email = session.member && await getUserEmailState(session.member.id);
    const body: Bootstrap = {
      trip: await getTrip(),
      members: await listMembers(),
      me: session.member,
      weather: session.weather,
      cities: await listCities(),
      stays: await listStays(),
      ideas: await listIdeas(session.member?.id ?? null),
      flights: await listFlights(),
      trains: await listTrains(),
      documents: await listTripDocuments(),
      // Journey only needs to know which activities have an accessible ticket.
      ...await walletSummary(),
      forwardingAddress: await getForwardingAddress(),
      memberEmail: email?.email ?? null,
      memberEmailVerified: email?.verified ?? false,
      unmatchedMail: [],
      pendingMail: session.member ? await listPendingMailFor(session.member.id) : [],
      status: {
        llm: llmConfigured() ? "live" : "demo",
        legacyTrackerToken: session.member ? await hasLegacyToken() : false,
        tracker: (await trackerConfigured(session.member?.id ?? null)) ? "live" : "test",
        google: googleConfigured() ? "live" : "off",
      },
    };
    body.transit = { enabled: timetableBudget() > 0, ...await personalTransit(body) };
    if (!sync) return json(body);
    const expenses = await listExpenses().catch(() => null);
    return json({ ...body, revision, expenses });
  });
}
