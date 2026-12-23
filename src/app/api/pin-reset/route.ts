import { assertSameSite, getSession } from "@/lib/auth";
import { pinResetBodySchema } from "@/lib/contract";
import { consumePinReset, readPinReset } from "@/lib/invites";
import { error, handleError, json, readJson } from "@/lib/http";
import { setUserPin } from "@/lib/users";

async function resetAccess(request: Request, token: string) {
  const info = await readPinReset(token);
  if (!info) return { info: null, canSetPin: false };
  const session = await getSession(request);
  const otherPerson = Boolean(session?.member && session.member.id !== info.userId);
  return { info, canSetPin: !otherPerson };
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const access = await resetAccess(request, token);
  if (!access.info) return error("This reset link is no longer valid", 404);
  return json({ name: access.info.name, canSetPin: access.canSetPin });
}

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const parsed = pinResetBodySchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) return error("Enter a new 8-digit PIN", 400);
    const access = await resetAccess(request, parsed.data.token);
    if (!access.info) return error("This reset link is no longer valid", 404);
    if (!access.canSetPin) return error("Only that person can set a new PIN", 403);
    const info = await consumePinReset(parsed.data.token);
    if (!info) return error("This reset link is no longer valid", 404);
    await setUserPin(info.userId, parsed.data.pin);
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
