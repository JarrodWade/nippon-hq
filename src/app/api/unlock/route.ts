import {
  createSession,
  markUnlockSuccess,
  reserveUnlockAttempt,
  sessionCookie,
  assertSameSite,
} from "@/lib/auth";
import { error, handleError, json, readJson } from "@/lib/http";
import { unlockBodySchema } from "@/lib/contract";
import { verifyUserPin } from "@/lib/users";
import { isPin } from "@/lib/pins";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const body = unlockBodySchema.safeParse(await readJson(request, 2048));
    const reserved = await reserveUnlockAttempt();
    if (!reserved) {
      return error("Too many attempts. Try again later.", 429);
    }
    const name = body.success ? (body.data.name ?? "").trim() : "";
    const pin = body.success ? (body.data.pin ?? body.data.password ?? "") : "";
    if (!name || !isPin(pin)) return error("Enter your name and 8-digit PIN", 400);
    const user = await verifyUserPin(name, pin);
    if (!user) return error("Wrong name or PIN", 401);
    await markUnlockSuccess(reserved);
    const token = await createSession(user.id);
    return json({ ok: true, me: user }, 200, { "Set-Cookie": sessionCookie(token, request) });
  } catch (err) {
    return handleError(err);
  }
}
