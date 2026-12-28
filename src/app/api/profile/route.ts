import { requirePerson } from "@/lib/auth";
import { error, handleError, json, readJson } from "@/lib/http";
import { assertSameSite } from "@/lib/auth";
import {
  bindProfileToSub,
  canSetUpFifthProfile,
  createProfileForSub,
  finishProfile,
  getProfileBySub,
  listProfileEmails,
  listUnboundProfiles,
  saveTemperatureUnit,
} from "@/lib/profile";
import { listPendingMailFor, pullReceivedMailQuietly } from "@/lib/inbound-mail";
import { personalLlmUsage } from "@/lib/llm-budget";
import { listTripsForUser } from "@/lib/trips";

export async function GET(request: Request) {
  try {
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub, person.email);
    if (profile?.ready) await pullReceivedMailQuietly();
    return json({
      grokName: person.name,
      grokEmail: person.email,
      profile,
      usage: profile?.ready ? await personalLlmUsage(profile.id) : null,
      canCreate: !profile && await canSetUpFifthProfile(person.email),
      unbound: profile ? [] : await listUnboundProfiles(person.email),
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
    const person = await requirePerson(request);
    const body = (await readJson(request, 4096)) as {
      action?: unknown;
      name?: unknown;
      userId?: unknown;
      pin?: unknown;
      temperatureUnit?: unknown;
    };
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "create") {
      const name = typeof body.name === "string" ? body.name : person.name;
      const profile = await createProfileForSub({ sub: person.sub, grokEmail: person.email, name });
      return json({ profile });
    }
    if (action === "bind") {
      const userId = typeof body.userId === "string" ? body.userId : "";
      const pin = typeof body.pin === "string" ? body.pin : "";
      if (!userId) return error("Pick the profile to keep", 400);
      const profile = await bindProfileToSub({ sub: person.sub, grokEmail: person.email, userId, pin });
      return json({ profile });
    }
    if (action === "finish") {
      const profile = await getProfileBySub(person.sub, person.email);
      if (!profile) return error("Create or bind a profile first", 400);
      const name = typeof body.name === "string" ? body.name : profile.name;
      return json({ profile: await finishProfile(profile.id, name) });
    }
    if (action === "temperature") {
      const profile = await getProfileBySub(person.sub, person.email);
      if (!profile) return error("Create or bind a profile first", 400);
      return json({ profile: await saveTemperatureUnit(profile.id, body.temperatureUnit) });
    }
    return error("Unknown profile action", 400);
  } catch (err) {
    return handleError(err);
  }
}
