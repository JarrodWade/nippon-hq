import { getForwardingAddress } from "./forward-address";
import { resendApiBase } from "./resend-receiving";
import { resendApiKey } from "./resend-webhook";

export async function sendConfirmEmail(to: string, confirmUrl: string): Promise<void> {
  const key = resendApiKey();
  if (!key) throw Object.assign(new Error("Mail sending is not configured"), { status: 503 });
  const fromAddress = await getForwardingAddress();
  if (!fromAddress) throw Object.assign(new Error("Mail sending is not configured"), { status: 503 });
  const response = await fetch(`${resendApiBase()}/emails`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    redirect: "error",
    body: JSON.stringify({
      from: `Nippon HQ <${fromAddress}>`,
      to: [to],
      subject: "Confirm your Nippon HQ forwarding email",
      text: `Confirm this address so forwarded bookings can land on your trip:\n\n${confirmUrl}\n`,
    }),
  });
  if (!response.ok) {
    throw Object.assign(new Error("Could not send the confirmation email"), { status: 502 });
  }
}
