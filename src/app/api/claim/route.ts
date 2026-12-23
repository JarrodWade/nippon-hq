import {
  createSession,
  groupSecretIsPin,
  markUnlockSuccess,
  passwordConfigured,
  passwordsMatch,
  reserveUnlockAttempt,
  sessionCookie,
  assertSameSite,
} from "@/lib/auth";
import { claimBodySchema, claimStartSchema } from "@/lib/contract";
import { error, handleError, json, readJson } from "@/lib/http";
import { claimWindowOpen, getUser, listUnclaimedUsers, setUserPin } from "@/lib/users";

export async function GET() {
  try {
    return json({
      open: passwordConfigured() && (await claimWindowOpen()),
      pin: groupSecretIsPin(),
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    if (!passwordConfigured()) return error("Setup isn't finished", 503);
    if (!(await claimWindowOpen())) return error("The claim window has closed", 403);
    const raw = await readJson(request, 2048);
    const reserved = await reserveUnlockAttempt();
    if (!reserved) return error("Too many attempts. Try again later.", 429);

    const start = claimStartSchema.safeParse(raw);
    const claim = claimBodySchema.safeParse(raw);
    const given = claim.success ? claim.data.password : start.success ? start.data.password : "";
    if (!passwordsMatch(given, process.env.ADMIN_PASSWORD ?? "")) {
      return error(groupSecretIsPin() ? "Wrong PIN" : "Wrong password", 401);
    }
    await markUnlockSuccess(reserved);

    if (!claim.success) {
      return json({ members: await listUnclaimedUsers() });
    }

    const user = await getUser(claim.data.userId);
    if (!user) return error("Unknown name", 404);
    if (user.claimed) return error("That name is already claimed", 409);
    await setUserPin(user.id, claim.data.pin);
    const token = await createSession(user.id);
    return json({ ok: true, me: { id: user.id, name: user.name } }, 200, {
      "Set-Cookie": sessionCookie(token, request),
    });
  } catch (err) {
    return handleError(err);
  }
}
