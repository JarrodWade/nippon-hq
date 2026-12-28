const LEGACY_PROFILE_IDS = ["m-jarrod", "m-joel", "m-robby", "m-sam"] as const;
export const OPTIONAL_PROFILE = "m-fifth";
type ProfileEmails = Record<string, string>;

// Only these explicitly named slots can create new rows. Keep them disjoint
// from legacy people, generated IDs and arbitrary keys in JSON.
export function isSelfSetupId(id: string | null): id is typeof OPTIONAL_PROFILE | `m-guest-${string}` {
  return id !== null && (id === OPTIONAL_PROFILE || /^m-guest-[a-z0-9][a-z0-9-]{0,31}$/.test(id));
}

export function normalizeAllowlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Prefer a JSON object keyed by profile ID. Existing installations can transition
// from four CSV fields without shifting anyone into an empty profile slot.
export function parseProfileEmails(raw: string | undefined): ProfileEmails | null {
  if (!raw?.trim()) return null;
  let ids: readonly string[] = LEGACY_PROFILE_IDS;
  let values: unknown[];
  if (raw.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      // JSON.parse silently keeps the last repeated key. This is a flat
      // string map, so the number of key tokens must match its own keys.
      if (raw.match(/"(?:\\.|[^"\\])*"\s*:/g)?.length !== Object.keys(parsed).length) return null;
      const extra = Object.keys(parsed).filter(id => !ids.includes(id));
      if (!extra.every(isSelfSetupId) || !ids.every(id => Object.hasOwn(parsed, id))) return null;
      ids = [...ids, ...extra];
      values = ids.map(id => parsed[id]);
    } catch {
      return null;
    }
  } else {
    values = raw.split(",");
  }
  if (values.length !== ids.length) return null;
  const result = {} as ProfileEmails;
  const seen = new Set<string>();
  for (const [index, id] of ids.entries()) {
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

export function profileIdForAllowlistedEmail(email: string): string | null {
  const profiles = parseProfileEmails(process.env.ALLOWED_EMAILS);
  const next = normalizeAllowlistEmail(email);
  if (!profiles || !next || isPlaceholderAllowlistEmail(next)) return null;
  return Object.keys(profiles).find(id => profiles[id] === next) ?? null;
}

export function emailIsAllowed(email: string): boolean {
  return profileIdForAllowlistedEmail(email) !== null;
}
