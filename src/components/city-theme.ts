import type { City, IdeaCategory } from "@/lib/contract";

export type CityLineTheme = {
  name: string;
  code: string;
  cssVar: string;
};

const KNOWN_CITIES: Record<string, CityLineTheme> = {
  tokyo: { name: "Tokyo", code: "TY", cssVar: "var(--tokyo)" },
  kyoto: { name: "Kyoto", code: "KY", cssVar: "var(--kyoto)" },
  osaka: { name: "Osaka", code: "OS", cssVar: "var(--osaka)" },
  hakone: { name: "Hakone", code: "HK", cssVar: "var(--rail-green)" },
  hiroshima: { name: "Hiroshima", code: "HR", cssVar: "var(--rail-amber)" },
  sapporo: { name: "Sapporo", code: "SP", cssVar: "var(--rail-teal)" },
  fukuoka: { name: "Fukuoka", code: "FK", cssVar: "var(--rail-pink)" },
  kanazawa: { name: "Kanazawa", code: "KZ", cssVar: "var(--rail-amber)" },
  nara: { name: "Nara", code: "NR", cssVar: "var(--rail-green)" },
  kamakura: { name: "Kamakura", code: "KM", cssVar: "var(--rail-teal)" },
  takayama: { name: "Takayama", code: "TK", cssVar: "var(--rail-pink)" },
  nagoya: { name: "Nagoya", code: "NG", cssVar: "var(--rail-amber)" },
  kobe: { name: "Kobe", code: "KB", cssVar: "var(--rail-teal)" },
};

const FALLBACK_VARS = [
  "var(--rail-green)",
  "var(--rail-teal)",
  "var(--rail-amber)",
  "var(--rail-pink)",
  "var(--osaka)",
  "var(--kyoto)",
];

function hashName(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) {
    h = (h * 31 + value.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getCityTheme(city: string): CityLineTheme {
  const normalized = city.trim().toLowerCase();
  const known = KNOWN_CITIES[normalized];
  if (known) return known;
  const clean = city.trim();
  const letters = clean.replace(/[^A-Za-z]/g, "").toUpperCase();
  const code = letters.slice(0, 2) || "JP";
  const cssVar = clean ? FALLBACK_VARS[hashName(normalized) % FALLBACK_VARS.length] : "var(--rail-default)";
  return {
    name: clean || "Japan",
    code,
    cssVar,
  };
}

export const IDEA_CATEGORIES: { value: IdeaCategory; label: string }[] = [
  { value: "food", label: "Food" },
  { value: "coffee", label: "Coffee" },
  { value: "sites", label: "Sites" },
  { value: "events", label: "Events" },
  { value: "travel", label: "Travel" },
];

export function categoryLabel(category: IdeaCategory): string {
  return IDEA_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

function parseUtcDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatShortDate(iso: string | null | undefined): string | null {
  const d = parseUtcDate(iso);
  if (!d) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function formatDateWithWeekday(iso: string | null | undefined): string | null {
  const d = parseUtcDate(iso);
  if (!d) return null;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function formatDateRange(startDate: string | null, endDate: string | null): string | null {
  const start = parseUtcDate(startDate);
  if (!start) return null;
  const end = parseUtcDate(endDate);
  const startStr = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(start);
  if (!end || startDate === endDate) return startStr;
  const sameMonth =
    start.getUTCFullYear() === end.getUTCFullYear() &&
    start.getUTCMonth() === end.getUTCMonth();
  const endStr = sameMonth
    ? String(end.getUTCDate())
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(end);
  return `${startStr}–${endStr}`;
}

export function cityPickerLabel(city: City, cities: City[] = []): string {
  const range = formatDateRange(city.startDate, city.endDate);
  if (range) return `${city.name} · ${range}`;
  const same = cities.filter((row) => row.name.trim().toLowerCase() === city.name.trim().toLowerCase());
  if (same.length < 2) return city.name;
  const index = same.findIndex((row) => row.id === city.id);
  return index > 0 ? `${city.name} (${index + 1})` : city.name;
}

export function formatCityDateSubtitle(city: City): string {
  const range = formatDateRange(city.startDate, city.endDate);
  if (range) {
    return city.dayCount > 0
      ? `${range} · ${city.dayCount} ${city.dayCount === 1 ? "day" : "days"}`
      : range;
  }
  if (city.dayCount > 0) {
    return `Dates not set · ${city.dayCount} ${city.dayCount === 1 ? "day" : "days"}`;
  }
  return "Dates not set";
}

export function formatDayHeading(dayNumber: number, startDate: string | null): {
  primary: string;
  dateLabel: string | null;
} {
  const dayLabel = `Day ${dayNumber}`;
  const base = parseUtcDate(startDate);
  if (!base) return { primary: dayLabel, dateLabel: null };
  base.setUTCDate(base.getUTCDate() + (dayNumber - 1));
  const primary = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(base);
  return { primary, dateLabel: dayLabel };
}

export function formatStationNumber(dayNumber: number): string {
  return String(dayNumber).padStart(2, "0");
}

export function deriveTripDateRange(cities: City[]): string | null {
  let earliest: string | null = null;
  let latest: string | null = null;
  for (const city of cities) {
    if (city.startDate) {
      if (!earliest || city.startDate < earliest) earliest = city.startDate;
      const end = city.endDate ?? city.startDate;
      if (!latest || end > latest) latest = end;
    }
  }
  if (!earliest) return null;
  return formatDateRange(earliest, latest);
}

export function countSpanDays(startDate: string, endDate: string): number | null {
  const s = parseUtcDate(startDate);
  const e = parseUtcDate(endDate);
  if (!s || !e) return null;
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function monthLabel(month: number | null | undefined): string | null {
  if (!month || month < 1 || month > 12) return null;
  return MONTH_NAMES[month - 1] ?? null;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function formatHistoryDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function tripDateLabel(trip?: { startDate?: string | null; endDate?: string | null }) {
  const start = parseUtcDate(trip?.startDate);
  const end = parseUtcDate(trip?.endDate);
  if (!start || !end) return null;
  const format = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return format.formatRange(start, end);
}
