import { isAiPilot, readAiEvents } from "@/lib/ai-health";
import { reviewPacket } from "@/lib/ai-review";
import { rollup } from "@/lib/ai-rollup";
import { withSession, json, error } from "@/lib/http";

export function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!isAiPilot(session)) return error("Not found", 404);
    const query = new URL(request.url).searchParams;
    const page = query.get("page") ?? "0";
    if (!/^\d{1,3}$/.test(page)) return error("Invalid page", 400);
    const events = await readAiEvents(session);
    return json(query.get("review") === "1" ? reviewPacket(events, Number(page)) : rollup(events), 200, {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
  });
}
