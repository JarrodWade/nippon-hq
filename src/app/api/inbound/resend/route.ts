import { receiveResendEmail } from "@/lib/inbound-mail";
import { error, handleError, json } from "@/lib/http";
import {
  readWebhookBody,
  readWebhookHeaders,
  resendApiKey,
  resendWebhookSecret,
  verifyResendWebhook,
} from "@/lib/resend-webhook";

export async function POST(request: Request) {
  try {
    if (!resendWebhookSecret()) return error("Mail receiving is not configured", 503);
    const payload = await readWebhookBody(request);
    if (!verifyResendWebhook(payload, readWebhookHeaders(request))) {
      return error("Invalid webhook", 401);
    }
    if (!resendApiKey()) return error("Mail receiving is not configured", 503);

    let event: { type?: unknown; data?: { email_id?: unknown; to?: unknown; from?: unknown; subject?: unknown } };
    try {
      event = JSON.parse(payload) as typeof event;
    } catch {
      return error("Invalid JSON", 400);
    }
    if (event.type !== "email.received") return json({ ok: true });
    const emailId = typeof event.data?.email_id === "string" ? event.data.email_id.trim() : "";
    if (!emailId) return error("Missing email", 400);
    const from = typeof event.data?.from === "string" ? event.data.from : "";
    const subject = typeof event.data?.subject === "string" ? event.data.subject : "";
    const result = await receiveResendEmail(emailId, from, subject, event.data?.to);
    return json({ ok: true, status: result.status });
  } catch (err) {
    return handleError(err);
  }
}
