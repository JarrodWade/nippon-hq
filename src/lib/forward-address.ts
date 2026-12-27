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

let discovered: { address: string; expires: number } | null = null;
let pending: Promise<string | null> | null = null;

async function discoverMailbox(): Promise<string | null> {
  try {
    const domains = [...new Set(await fetchReceivingDomains())];
    const owned = domains.find(domain => domain === "nipponhq.app");
    const managed = domains.filter(domain => domain.endsWith(".resend.app"));
    // Preserve existing single-domain setups, never choose by provider list order.
    const domain = owned ?? (managed.length === 1 ? managed[0] : domains.length === 1 ? domains[0] : null);
    return domain ? normalizeEmailAddress(`${SHARED_LOCAL_PART}@${domain}`) : null;
  } catch {
    return null;
  }
}

/** A malformed override must never silently switch to a different inbox. */
export async function getForwardingAddress(): Promise<string | null> {
  if (!resendApiKey()) return null;
  const configured = process.env.BOOKING_FORWARD_ADDRESS;
  if (configured !== undefined && configured !== "") {
    const address = normalizeEmailAddress(configured);
    return address && !/[,;<>]/.test(address) ? address : null;
  }
  if (process.env.VITEST === "true") return discoverMailbox();
  if (discovered && discovered.expires > Date.now()) return discovered.address;
  pending ??= discoverMailbox().then(address => {
    if (address) discovered = { address, expires: Date.now() + 5 * 60_000 };
    return address;
  }).finally(() => { pending = null; });
  return pending;
}
