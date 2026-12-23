export type CityLineTheme = {
  name: string;
  code: string;
  color: string;
  cssVar: string;
};

const KNOWN_CITIES: Record<string, CityLineTheme> = {
  tokyo: { name: "Tokyo", code: "TY", color: "#E4432D", cssVar: "var(--tokyo)" },
  kyoto: { name: "Kyoto", code: "KY", color: "#6B4FA0", cssVar: "var(--kyoto)" },
  osaka: { name: "Osaka", code: "OS", color: "#1F6FB8", cssVar: "var(--osaka)" },
};

export function getCityTheme(city: string): CityLineTheme {
  const normalized = city.trim().toLowerCase();
  const known = KNOWN_CITIES[normalized];
  if (known) return known;
  const clean = city.trim();
  const code = clean.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "JP";
  return {
    name: clean || "Japan",
    code,
    color: "#4B5563",
    cssVar: "var(--rail-default)",
  };
}

export const PRIMARY_CITIES = ["Tokyo", "Kyoto", "Osaka"] as const;

export function formatDayHeading(dayNumber: number, startDate: string | null): {
  primary: string;
  dateLabel: string | null;
} {
  const primary = `Day ${dayNumber}`;
  if (!startDate) return { primary, dateLabel: null };
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate.trim());
  if (!match) return { primary, dateLabel: null };
  const base = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(base.getTime())) return { primary, dateLabel: null };
  base.setUTCDate(base.getUTCDate() + (dayNumber - 1));
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(base);
  return { primary, dateLabel };
}

export function formatStationNumber(dayNumber: number): string {
  return String(dayNumber).padStart(2, "0");
}
