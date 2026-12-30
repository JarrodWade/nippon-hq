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

export type ImportDateContext = {
  tripYear?: number | null;
  tripMonth?: number | null;
  windowStart?: string | null;
  windowEnd?: string | null;
  now?: Date;
};

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_NAME =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function calendarOrNull(year: number, month: number, day: number): string | null {
  const value = `${year}-${pad2(month)}-${pad2(day)}`;
  return isCalendarDate(value) ? value : null;
}

function monthNumber(name: string): number | null {
  return MONTH_INDEX[name.toLowerCase()] ?? null;
}

/** Year to use when a booking screenshot shows a month and day with no year. */
export function tripDateContext(input: {
  cities: { startDate: string | null; endDate: string | null }[];
  tripMonth: number | null;
  tripStartDate?: string | null;
  tripEndDate?: string | null;
  now?: Date;
}): ImportDateContext {
  const starts = [
    ...(input.tripStartDate ? [input.tripStartDate] : []),
    ...input.cities.map((city) => city.startDate).filter((value): value is string => Boolean(value)),
  ].sort();
  const ends = [
    ...(input.tripEndDate || input.tripStartDate ? [input.tripEndDate ?? input.tripStartDate!] : []),
    ...input.cities
      .map((city) => city.endDate ?? city.startDate)
      .filter((value): value is string => Boolean(value)),
  ].sort();
  const windowStart = starts[0] ?? null;
  const windowEnd = ends[ends.length - 1] ?? null;
  const now = input.now ?? new Date();
  let tripYear = windowStart ? Number(windowStart.slice(0, 4)) : null;
  if (tripYear == null && input.tripMonth) {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    tripYear = input.tripMonth < month ? year + 1 : year;
  }
  return {
    tripYear,
    tripMonth: input.tripMonth,
    windowStart,
    windowEnd,
    now,
  };
}

const NO_CONTEXT_LOOKBACK_DAYS = 30;

function inferYear(month: number, day: number, context?: ImportDateContext): number | null {
  const now = context?.now ?? new Date();
  const hasTripContext = Boolean(context?.tripYear || context?.windowStart);
  if (hasTripContext) {
    const years = new Set<number>();
    if (context?.tripYear) {
      years.add(context.tripYear - 1);
      years.add(context.tripYear);
      years.add(context.tripYear + 1);
    } else {
      years.add(now.getUTCFullYear());
      years.add(now.getUTCFullYear() + 1);
    }
    const target =
      context?.windowStart ??
      `${context!.tripYear}-${pad2(context!.tripMonth ?? 1)}-01`;
    let best: { year: number; distance: number } | null = null;
    for (const year of years) {
      const candidate = calendarOrNull(year, month, day);
      if (!candidate) continue;
      const distance = Math.abs(daysBetween(target, candidate));
      if (!best || distance < best.distance) best = { year, distance };
    }
    return best?.year ?? null;
  }

  // Without trip/city/month context, prefer upcoming dates with a 30-day lookback grace window.
  const today = calendarDateInZone("UTC", now);
  const currentYear = now.getUTCFullYear();
  const candidates = [currentYear - 1, currentYear, currentYear + 1];
  let bestEligible: { year: number; diff: number } | null = null;
  let fallback: { year: number; distance: number } | null = null;
  for (const year of candidates) {
    const candidate = calendarOrNull(year, month, day);
    if (!candidate) continue;
    const diff = daysBetween(today, candidate);
    if (diff >= -NO_CONTEXT_LOOKBACK_DAYS && (!bestEligible || diff < bestEligible.diff)) {
      bestEligible = { year, diff };
    }
    const distance = Math.abs(diff);
    if (!fallback || distance < fallback.distance) fallback = { year, distance };
  }
  return bestEligible?.year ?? fallback?.year ?? null;
}

function parseNumericOrJapaneseDate(text: string, context?: ImportDateContext): string | null {
  const jp = text.match(/(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (jp) {
    const month = Number(jp[2]);
    const day = Number(jp[3]);
    const year = jp[1] ? Number(jp[1]) : inferYear(month, day, context);
    if (year) return calendarOrNull(year, month, day);
  }
  const ymd = text.match(/\b(20\d{2})[/.](\d{1,2})[/.](\d{1,2})\b/);
  if (ymd) {
    return calendarOrNull(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }
  const mdy = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (mdy) {
    return calendarOrNull(Number(mdy[3]), Number(mdy[1]), Number(mdy[2]));
  }
  const md = text.match(/(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?![\d/.-])/);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const year = inferYear(month, day, context);
      if (year) return calendarOrNull(year, month, day);
    }
  }
  return null;
}

function parseNamedDate(text: string, context?: ImportDateContext): string | null {
  const named = text.match(
    new RegExp(
      `\\b(?:${WEEKDAY},?\\s+)?(${MONTH_NAME})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`,
      "i",
    ),
  );
  if (named) {
    const month = monthNumber(named[1]!);
    const day = Number(named[2]);
    const year = named[3] ? Number(named[3]) : month ? inferYear(month, day, context) : null;
    if (month && year) return calendarOrNull(year, month, day);
  }
  const dayFirst = text.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_NAME})\\.?(?:,?\\s+(20\\d{2}))?\\b`, "i"),
  );
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = monthNumber(dayFirst[2]!);
    const year = dayFirst[3] ? Number(dayFirst[3]) : month ? inferYear(month, day, context) : null;
    if (month && year) return calendarOrNull(year, month, day);
  }
  return null;
}

/** Turn a booking date into YYYY-MM-DD, including named, numeric slash/dot, and Japanese dates. */
export function normalizeImportDate(value: string | null | undefined, context?: ImportDateContext): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!text) return null;
  const iso = text.match(/(20\d{2}-\d{2}-\d{2})/);
  if (iso && isCalendarDate(iso[1]!)) return iso[1]!;
  return parseNamedDate(text, context) ?? parseNumericOrJapaneseDate(text, context);
}

/** Extract all valid calendar dates (ISO, named, numeric, or Japanese) from free-form text. */
export function extractImportDates(text: string, context?: ImportDateContext): string[] {
  const found = new Set<string>();
  const add = (value: string | null) => {
    if (value && isCalendarDate(value)) found.add(value);
  };
  for (const match of text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)) {
    add(match[1] ?? null);
  }
  const namedRe = new RegExp(
    `\\b(?:${WEEKDAY},?\\s+)?(?:${MONTH_NAME})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d{2})?\\b`,
    "gi",
  );
  for (const match of text.matchAll(namedRe)) add(parseNamedDate(match[0], context));
  const dayFirstRe = new RegExp(
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH_NAME})\\.?(?:,?\\s+20\\d{2})?\\b`,
    "gi",
  );
  for (const match of text.matchAll(dayFirstRe)) add(parseNamedDate(match[0], context));
  for (const match of text.matchAll(/(?:20\d{2}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日/g)) {
    add(parseNumericOrJapaneseDate(match[0], context));
  }
  for (const match of text.matchAll(/\b20\d{2}[/.]\d{1,2}[/.]\d{1,2}\b/g)) {
    add(parseNumericOrJapaneseDate(match[0], context));
  }
  for (const match of text.matchAll(/\b\d{1,2}\/\d{1,2}\/20\d{2}\b/g)) {
    add(parseNumericOrJapaneseDate(match[0], context));
  }
  return [...found];
}

const CHECK_IN_LABEL = /^check[\s-]*in\b[:\s]*(.*)$/i;
const CHECK_OUT_LABEL = /^check[\s-]*out\b[:\s]*(.*)$/i;

/** Whole-source fallback is unsafe when several stays share a document.
 * Count hotels per source, not across attachments. A parser can also return
 * just one hotel from text that visibly contains several reservations. */
export function isSingleStaySource(text: string, hotelCount = 1): boolean {
  if (hotelCount !== 1 || !text.trim()) return false;
  const body = text.normalize("NFKC");
  if ((body.match(/\bcheck[ -]*in\b|チェックイン/gi) ?? []).length > 1 ||
      (body.match(/\bcheck[ -]*out\b|チェックアウト/gi) ?? []).length > 1) return false;

  // Two partial bookings may have just one check-in and one checkout
  // between them. Look for property headings even without a second date.
  const heading = /\b(?:hotel|stay|property|inn)(?: name)?\s*:|(?:宿泊施設名|ホテル名)\s*:|\b(?:booked|reservation|stay) at\b/gi;
  let property: string | undefined;
  let endpoints = 0;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (CHECK_IN_LABEL.test(line) || CHECK_OUT_LABEL.test(line) || /^チェック(?:イン|アウト)/.test(line)) {
      endpoints++;
      continue;
    }
    const labels = line.match(heading);
    if (labels && labels.length > 1) return false;
    const named = line.length <= 100 && /\b(?:hotel|inn|ryokan|resort|lodge)\b|ホテル|旅館/i.test(line) &&
      !/^(?:subject|address|access|booking|your |reservation|hotel (?:reservation|confirmation|details|address))|[:@]/i.test(line);
    if (!labels && !named) continue;
    if (endpoints === 1) return false;
    const name = (labels ? line.split(heading)[1] : line).trim().toLowerCase();
    if (property !== undefined && (!name || property !== name)) return false;
    property = name;
  }
  return true;
}

const administrativeDate = /\b(?:payment|paid|issued?|purchase|receipt|cancel(?:lation)?|deadline|booked|booking date|reservation date|sent)\b|購入日|予約日|発行日|支払|期限/i;
function dateFromLabel(lines: string[], index: number, rest: string, context?: ImportDateContext): string | null {
  if (administrativeDate.test(rest)) return null;
  const sameLine = normalizeImportDate(rest, context);
  if (sameLine) return sameLine;
  for (let next = index + 1; next < lines.length && next <= index + 2; next += 1) {
    const line = lines[next]!;
    if (!line || administrativeDate.test(line) || CHECK_IN_LABEL.test(line) || CHECK_OUT_LABEL.test(line)) break;
    const parsed = normalizeImportDate(line, context);
    if (parsed) return parsed;
  }
  return null;
}

/** Read Check-in / Checkout labels when the date is on the same line or the next line. */
export function parseLabeledStayDates(
  text: string,
  context?: ImportDateContext,
): { checkIn: string | null; checkOut: string | null } {
  if (!isSingleStaySource(text)) return { checkIn: null, checkOut: null };
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  let checkIn: string | null = null;
  let checkOut: string | null = null;
  for (const [index, line] of lines.entries()) {
    const inbound = line.match(CHECK_IN_LABEL);
    if (inbound && !checkIn) checkIn = dateFromLabel(lines, index, inbound[1] ?? "", context);
    const outbound = line.match(CHECK_OUT_LABEL);
    if (outbound && !checkOut) checkOut = dateFromLabel(lines, index, outbound[1] ?? "", context);
  }
  return { checkIn, checkOut };
}

function utcDay(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86_400_000;
}

export function daysBetween(from: string, to: string): number {
  return utcDay(to) - utcDay(from);
}

export function dateText(value: string | Date): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

export function addDays(value: string | Date, days: number): string {
  return new Date((utcDay(dateText(value)) + days) * 86_400_000).toISOString().slice(0, 10);
}
