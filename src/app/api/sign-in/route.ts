import { reserveSignInAttempt } from "@/lib/auth";
import { emailIsAllowed, normalizeAllowlistEmail } from "@/lib/allowlist";
import { error, handleError, json, readJson } from "@/lib/http";
import { assertSameSite } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const reserved = await reserveSignInAttempt();
    if (!reserved) return error("Too many sign-in attempts. Try again later.", 429);
    const body = (await readJson(request, 2048)) as { email?: unknown };
    const email = typeof body.email === "string" ? normalizeAllowlistEmail(body.email) : "";
    if (!email || !email.includes("@")) return error("Enter your email", 400);
    // Allowlist is the backstop after Clerk. Do not tell the caller whether the email is listed.
    if (!emailIsAllowed(email)) return json({ ok: true });
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
