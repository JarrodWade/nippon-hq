const JAPAN_OFFSET = "+09:00";

/** Local Open-Meteo time (`YYYY-MM-DDTHH:mm`) in Asia/Tokyo to ISO with offset. */
export function openMeteoLocalToIso(local: string): string {
  if (local.includes("+") || local.endsWith("Z")) return local;
  const withSeconds = local.length === 16 ? `${local}:00` : local;
  return `${withSeconds}${JAPAN_OFFSET}`;
}

export function nowJapanIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${JAPAN_OFFSET}`;
}