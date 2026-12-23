import {
  clientKey,
  createSession,
  passwordConfigured,
  passwordsMatch,
  recordAttempt,
  sessionCookie,
  tooManyFailures,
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
    const key = clientKey(request);
    if (await tooManyFailures(key)) {
      return error("Too many attempts. Try again later.", 429);
    }
    const body = unlockBodySchema.safeParse(await readJson(request));
    const given = body.success ? body.data.password : "";
    const expected = process.env.ADMIN_PASSWORD ?? "";
    const ok = passwordsMatch(given, expected);
    await recordAttempt(key, ok);
    if (!ok) return error("Wrong password", 401);
    const token = await createSession();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, request) });
  } catch (err) {
    return handleError(err);
  }
}
