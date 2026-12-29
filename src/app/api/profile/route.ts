import { isAiPilot } from "@/lib/ai-health";
import { assertSameSite, requirePerson, speculative } from "@/lib/auth";
import { error, handleError, json, readJson } from "@/lib/http";
import {
  claimAssignedProfile,
  canSetUpProfile,
  createProfileForSub,
  finishProfile,
  getProfileBySub,
  listProfileEmails,
  saveJourneyWeather,
  saveTemperatureUnit,
} from "@/lib/profile";
import { listPendingMailFor, pullReceivedMailQuietly } from "@/lib/inbound-mail";
import { personalLlmUsage } from "@/lib/llm-budget";
import { listTripsForUser } from "@/lib/trips";

export async function GET(request: Request) {
  try {
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub, person.email);
    if (profile?.ready && !speculative(request)) await pullReceivedMailQuietly();
    return json({
      grokName: person.name,
      grokEmail: person.email,
      profile,
      aiHealth: !!profile?.ready && isAiPilot({ tokenHash: person.sub, member: { id: profile.id, name: profile.name } }),
      usage: profile?.ready ? await personalLlmUsage(profile.id) : null,
      canCreate: !profile && await canSetUpProfile(person.email),
      unbound: [], // Old clients must never offer a profile picker.
      emails: profile ? await listProfileEmails(profile.id) : [],
      pendingMail: profile?.ready ? await listPendingMailFor(profile.id) : [],
      trips: profile?.ready ? await listTripsForUser(profile.id) : [],
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    if (speculative(request)) return error("Forbidden", 403);
    const person = await requirePerson(request);
    const body = (await readJson(request, 4096)) as {
      action?: unknown;
      name?: unknown;
      temperatureUnit?: unknown;
      journeyWeather?: unknown;
    };
    const action = typeof body?.action === "string" ? body.action : "";
    if (action === "bind") return error("Reload to finish signing in", 410);
    if (action === "claim") {
      if (Object.keys(body).length !== 1) return error("Unexpected profile selection", 400);
      const profile = await claimAssignedProfile(person);
      return json(profile ? { ready: true } : { canCreate: true });
    }
    if (action === "create") {
      if (Object.keys(body).some(k => k !== "action" && k !== "name")) return error("Unexpected profile selection", 400);
      const name = typeof body.name === "string" ? body.name : "";
      const profile = await createProfileForSub({ ...person, name });
      return json({ profile });
    }
    if (action === "finish") {
      const profile = await getProfileBySub(person.sub, person.email);
      if (!profile?.ready) return error("Finish your profile first", 401);
      const name = typeof body.name === "string" ? body.name : profile.name;
      return json({ profile: await finishProfile(profile.id, name) });
    }
    if (action === "temperature" || action === "journeyWeather") {
      const profile = await getProfileBySub(person.sub, person.email);
      if (!profile?.ready) return error("Finish your profile first", 401);
      if (action === "journeyWeather") return json({ profile: await saveJourneyWeather(profile.id, body.journeyWeather) });
      return json({ profile: await saveTemperatureUnit(profile.id, body.temperatureUnit) });
    }
    return error("Unknown profile action", 400);
  } catch (err) {
    return handleError(err);
  }
}
