import {
  clientKey,
  createSession,
  markUnlockSuccess,
  passwordConfigured,
  passwordsMatch,
  reserveUnlockAttempt,
  sessionCookie,
  assertSameSite,
} from "@/lib/auth";
import { error, handleError, json, readJson } from "@/lib/http";
import { unlockBodySchema } from "@/lib/contract";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    if (!passwordConfigured()) {
      return error("Setup isn't finished", 503);
    }
    const reserved = await reserveUnlockAttempt(clientKey(request));
    if (!reserved) {
      return error("Too many attempts. Try again later.", 429);
    }
    const body = unlockBodySchema.safeParse(await readJson(request));
    const given = body.success ? body.data.password : "";
    const expected = process.env.ADMIN_PASSWORD ?? "";
    const ok = passwordsMatch(given, expected);
    if (!ok) return error("Wrong password", 401);
    await markUnlockSuccess(reserved);
    const token = await createSession();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, request) });
  } catch (err) {
    return handleError(err);
  }
}
