/**
 * The only allowlist. Every access check and Clerk invite-only setup reads this.
 * Replace the remaining placeholder address when Robby sends theirs.
 */
export const ALLOWED_EMAILS = [
  "jayrodwade98@gmail.com",
  "joeljw00@gmail.com",
  "robby@placeholder.com",
  "srmennella@outlook.com",
] as const;

/** Seeded trip profiles, in the same order as ALLOWED_EMAILS. */
export const ALLOWED_PROFILE_IDS = ["m-jarrod", "m-joel", "m-robby", "m-sam"] as const;

export function normalizeAllowlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailIsAllowed(email: string): boolean {
  const next = normalizeAllowlistEmail(email);
  if (!next) return false;
  return (ALLOWED_EMAILS as readonly string[]).includes(next);
}

export function isPlaceholderAllowlistEmail(email: string): boolean {
  return normalizeAllowlistEmail(email).endsWith("@placeholder.com");
}

export function profileIdForAllowlistedEmail(email: string): string | null {
  const next = normalizeAllowlistEmail(email);
  const index = (ALLOWED_EMAILS as readonly string[]).indexOf(next);
  if (index < 0) return null;
  return ALLOWED_PROFILE_IDS[index] ?? null;
}
