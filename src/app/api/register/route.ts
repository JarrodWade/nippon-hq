import { createSession, markUnlockSuccess, reserveUnlockAttempt, sessionCookie, assertSameSite } from "@/lib/auth";
import { registerBodySchema } from "@/lib/contract";
import { error, handleError, json, readJson } from "@/lib/http";
import { createUser } from "@/lib/users";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const reserved = await reserveUnlockAttempt();
    if (!reserved) return error("Too many attempts. Try again later.", 429);
    const parsed = registerBodySchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) return error("Enter a name and an 8-digit PIN", 400);
    const user = await createUser(parsed.data.name, parsed.data.pin);
    await markUnlockSuccess(reserved);
    const token = await createSession(user.id);
    return json({ ok: true, me: user }, 200, { "Set-Cookie": sessionCookie(token, request) });
  } catch (err) {
    return handleError(err);
  }
}
