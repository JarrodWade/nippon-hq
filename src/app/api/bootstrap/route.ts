import type { Bootstrap } from "@/lib/contract";
import { json, withSession } from "@/lib/http";
import { listFlights } from "@/lib/flights";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { ensureWelcome, googleConfigured, listMembers, llmConfigured, trackerConfigured } from "@/lib/store";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    await ensureWelcome();
    const body: Bootstrap = {
      trip: await getTrip(),
      members: await listMembers(),
      me: session.member,
      cities: await listCities(),
      stays: await listStays(),
      ideas: await listIdeas(session.member?.id ?? null),
      flights: await listFlights(),
      status: {
        llm: llmConfigured() ? "live" : "demo",
        tracker: (await trackerConfigured(session.member?.id ?? null)) ? "live" : "test",
        google: googleConfigured() ? "live" : "off",
      },
    };
    return json(body);
  });
}
