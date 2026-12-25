export const ALLOWED_PROFILE_IDS = ["m-jarrod", "m-joel", "m-robby", "m-sam"] as const;
type ProfileId = (typeof ALLOWED_PROFILE_IDS)[number];
type ProfileEmails = Record<ProfileId, string>;

export function normalizeAllowlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Prefer a JSON object keyed by profile ID. Existing installations can transition
// from four CSV fields without shifting anyone into an empty profile slot.
export function parseProfileEmails(raw: string | undefined): ProfileEmails | null {
  if (!raw?.trim()) return null;
  let values: unknown[];
  if (raw.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      if (Object.keys(parsed).length !== ALLOWED_PROFILE_IDS.length) return null;
      values = ALLOWED_PROFILE_IDS.map(id => parsed[id]);
    } catch {
      return null;
    }
  } else {
    values = raw.split(",");
  }
  if (values.length !== ALLOWED_PROFILE_IDS.length) return null;
  const result = {} as ProfileEmails;
  const seen = new Set<string>();
  for (const [index, id] of ALLOWED_PROFILE_IDS.entries()) {
    const value = values[index];
    if (typeof value !== "string") return null;
    const email = normalizeAllowlistEmail(value);
    if (email.length > 254 || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email) || seen.has(email)) return null;
    result[id] = email;
    seen.add(email);
  }
  return result;
}

export function getAllowedEmails(): string[] {
  return Object.values(parseProfileEmails(process.env.ALLOWED_EMAILS) ?? {});
}

export const ALLOWED_EMAILS: readonly string[] = getAllowedEmails();

export function isPlaceholderAllowlistEmail(email: string): boolean {
  return normalizeAllowlistEmail(email).endsWith("@placeholder.com");
}

export function profileIdForAllowlistedEmail(email: string): ProfileId | null {
  const profiles = parseProfileEmails(process.env.ALLOWED_EMAILS);
  const next = normalizeAllowlistEmail(email);
  if (!profiles || !next || isPlaceholderAllowlistEmail(next)) return null;
  return ALLOWED_PROFILE_IDS.find(id => profiles[id] === next) ?? null;
}

export function emailIsAllowed(email: string): boolean {
  return profileIdForAllowlistedEmail(email) !== null;
}
