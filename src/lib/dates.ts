const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function resolveTimeZone(raw: string | null | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    return "UTC";
  }
}

export function calendarDateInZone(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function parseNoteDate(text: string): string | null {
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso && isCalendarDate(iso[1])) return iso[1];
  return null;
}

/** Keep a booking date only when it is already a calendar day, or starts with one. */
export function normalizeImportDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const iso = value.trim().match(/(20\d{2}-\d{2}-\d{2})/);
  if (iso && isCalendarDate(iso[1]!)) return iso[1]!;
  return null;
}

function utcDay(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86_400_000;
}

export function daysBetween(from: string, to: string): number {
  return utcDay(to) - utcDay(from);
}

export function addDays(value: string, days: number): string {
  return new Date((utcDay(value) + days) * 86_400_000).toISOString().slice(0, 10);
}
