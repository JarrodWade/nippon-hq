import { error, handleError, json, readJson } from "@/lib/http";
import { assertSameSite, requirePerson } from "@/lib/auth";
import { confirmProfileEmail, getProfileBySub } from "@/lib/profile";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub, person.email);
    if (!profile?.ready) return error("Finish your profile first", 401);
    const body = (await readJson(request, 2048)) as { token?: unknown };
    const token = typeof body.token === "string" ? body.token : "";
    if (!token.trim()) return error("That confirmation link is not valid", 400);
    const email = await confirmProfileEmail(token, profile.id);
    return json({ ok: true, email });
  } catch (err) {
    return handleError(err);
  }
}
