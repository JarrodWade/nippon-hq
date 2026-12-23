import { json, withSession } from "@/lib/http";
import {
  ensureWelcome,
  getTrip,
  listItems,
  listMembers,
  listRecommendations,
  llmConfigured,
  trackerConfigured,
} from "@/lib/store";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    await ensureWelcome();
    return json({
      trip: await getTrip(),
      members: await listMembers(),
      me: session.member,
      items: await listItems(),
      recommendations: await listRecommendations(session.member?.id ?? null),
      status: { llm: llmConfigured() ? "live" : "demo", tracker: trackerConfigured() ? "live" : "test" },
    });
  });
}
