import { fetchReceivingDomains } from "./resend-receiving";
import { resendApiKey } from "./resend-webhook";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHARED_LOCAL_PART = "bookings";

export function normalizeEmailAddress(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 200 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

export function extractEmailAddress(value: string): string {
  const angled = value.match(/<([^>]+)>/);
  return normalizeEmailAddress(angled?.[1] ?? value) ?? "";
}

/** Shared forwarding address from configuration or Resend. Never invent one, and never ask a member to type it. */
export async function getForwardingAddress(): Promise<string | null> {
  const fromEnv = normalizeEmailAddress(process.env.BOOKING_FORWARD_ADDRESS ?? "");
  if (fromEnv) return fromEnv;
  if (!resendApiKey()) return null;
  try {
    const domains = await fetchReceivingDomains();
    const owned = domains.find((domain) => domain === "nipponhq.app");
    const managed = domains.find((domain) => domain.endsWith(".resend.app"));
    const domain = owned ?? managed ?? domains[0];
    return domain ? normalizeEmailAddress(`${SHARED_LOCAL_PART}@${domain}`) : null;
  } catch {
    return null;
  }
}
