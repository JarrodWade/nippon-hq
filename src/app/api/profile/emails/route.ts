import { publicAppOrigin } from "@/lib/app-origin";
import { assertSameSite, requireSession } from "@/lib/auth";
import { normalizeEmailAddress } from "@/lib/forward-address";
import { error, handleError, json, readJson } from "@/lib/http";
import { addProfileEmail, listProfileEmails, removeProfileEmail } from "@/lib/profile";
import { sendConfirmEmail } from "@/lib/resend-send";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    if (!session.member) return error("Locked", 401);
    return json({ emails: await listProfileEmails(session.member.id) });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const session = await requireSession(request);
    if (!session.member) return error("Locked", 401);
    const body = (await readJson(request, 4096)) as { email?: unknown; resendId?: unknown; removeId?: unknown };
    if (typeof body.removeId === "string" && body.removeId.trim()) {
      await removeProfileEmail(session.member.id, body.removeId.trim());
      return json({ emails: await listProfileEmails(session.member.id) });
    }
    if (typeof body.resendId === "string" && body.resendId.trim()) {
      const current = (await listProfileEmails(session.member.id)).find((row) => row.id === body.resendId);
      if (!current) return error("That address is not on your profile", 404);
      const saved = await addProfileEmail(session.member.id, current.email);
      if (saved.token) {
        const origin = publicAppOrigin(request);
        try {
          await sendConfirmEmail(saved.email.email, `${origin}/verify-email/${saved.token}`);
        } catch (err) {
          const emails = await listProfileEmails(session.member.id);
          const message = err instanceof Error ? err.message : "Could not send the confirmation email";
          return json({ emails, error: `${message}. The address is saved and still needs confirmation.` }, 503);
        }
      }
      return json({ emails: await listProfileEmails(session.member.id) });
    }
    const email = typeof body.email === "string" ? normalizeEmailAddress(body.email) : null;
    if (!email) return error("Enter the email you forward from", 400);
    const saved = await addProfileEmail(session.member.id, email);
    if (saved.token) {
      const origin = publicAppOrigin(request);
      try {
        await sendConfirmEmail(saved.email.email, `${origin}/verify-email/${saved.token}`);
      } catch (err) {
        const emails = await listProfileEmails(session.member.id);
        const message = err instanceof Error ? err.message : "Could not send the confirmation email";
        return json({ emails, error: `${message}. The address is saved and still needs confirmation.` }, 503);
      }
    }
    return json({ emails: await listProfileEmails(session.member.id) });
  } catch (err) {
    return handleError(err);
  }
}
