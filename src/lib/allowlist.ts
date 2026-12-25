/**
 * Single allowlist source, read from the ALLOWED_EMAILS environment variable
 * as a comma-separated list in profile order: Jarrod, Joel, Robby, Sam.
 * Do not commit real email addresses to this file.
 */
export const ALLOWED_PROFILE_IDS = ["m-jarrod", "m-joel", "m-robby", "m-sam"] as const;

export function normalizeAllowlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getAllowedEmails(): string[] {
  const raw = process.env.ALLOWED_EMAILS ?? "";
  return raw
    .split(",")
    .map(normalizeAllowlistEmail)
    .filter((email) => email.length > 0);
}

export const ALLOWED_EMAILS: readonly string[] = getAllowedEmails();

export function emailIsAllowed(email: string): boolean {
  const next = normalizeAllowlistEmail(email);
  if (!next) return false;
  return getAllowedEmails().includes(next);
}

export function isPlaceholderAllowlistEmail(email: string): boolean {
  return normalizeAllowlistEmail(email).endsWith("@placeholder.com");
}

export function profileIdForAllowlistedEmail(email: string): string | null {
  const next = normalizeAllowlistEmail(email);
  const index = getAllowedEmails().indexOf(next);
  if (index < 0) return null;
  return ALLOWED_PROFILE_IDS[index] ?? null;
}
