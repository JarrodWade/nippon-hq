import type { Bootstrap } from "@/lib/contract";
import { json, withTrip } from "@/lib/http";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { ensureWelcome, googleConfigured, listMembers, llmConfigured, trackerConfigured } from "@/lib/store";
import { getForwardingAddress } from "@/lib/forward-address";
import { listUnmatchedMailFor } from "@/lib/inbound-mail";
import { listTripDocuments } from "@/lib/trip-documents";
import { getUserEmail } from "@/lib/users";

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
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
      memberEmail: session.member ? await getUserEmail(session.member.id) : null,
      unmatchedMail: session.member ? await listUnmatchedMailFor(session.member.id) : [],
      status: {
        llm: llmConfigured() ? "live" : "demo",
        tracker: (await trackerConfigured(session.member?.id ?? null)) ? "live" : "test",
        google: googleConfigured() ? "live" : "off",
      },
    };
    return json(body);
  });
}
