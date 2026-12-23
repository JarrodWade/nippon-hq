import { createSession, sessionCookie, assertSameSite } from "@/lib/auth";
import { pinResetBodySchema } from "@/lib/contract";
import { consumePinReset, readPinReset } from "@/lib/invites";
import { error, handleError, json, readJson } from "@/lib/http";
import { setUserPin } from "@/lib/users";

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const info = await readPinReset(token);
  if (!info) return error("This reset link is no longer valid", 404);
  return json({ name: info.name });
}

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const parsed = pinResetBodySchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) return error("Enter a new 8-digit PIN", 400);
    const info = await consumePinReset(parsed.data.token);
    if (!info) return error("This reset link is no longer valid", 404);
    await setUserPin(info.userId, parsed.data.pin);
    const token = await createSession(info.userId);
    return json({ ok: true, me: { id: info.userId, name: info.name } }, 200, {
      "Set-Cookie": sessionCookie(token, request),
    });
  } catch (err) {
    return handleError(err);
  }
}
