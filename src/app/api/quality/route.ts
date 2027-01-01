import { z } from "zod";
import { isAiPilot } from "@/lib/ai-health";
import { consentFor, setConsent } from "@/lib/quality-queue";
import { qualityReport } from "@/lib/quality-report";
import { error, json, readJson, withSession } from "@/lib/http";

export function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const consent = await consentFor(session.member.id);
    if (!isAiPilot(session)) return json({ consent });
    // A dashboard outage must not prevent someone from withdrawing consent.
    const report = await qualityReport(session).catch(() => undefined);
    return json({ consent, report });
  });
}

export function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const body = z.strictObject({ consent: z.boolean() }).safeParse(await readJson(request, 256));
    if (!body.success) return error("Choose a review setting", 400);
    await setConsent(session.member.id, body.data.consent);
    return json({ consent: body.data.consent });
  });
}
