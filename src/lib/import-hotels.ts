import type { ImportItem } from "./contract";
import { daysBetween, isCalendarDate, type ImportDateContext } from "./dates";
import { blankImportItem } from "./import-evidence";
import { IMPORT_ITEM_MAX } from "./import-itinerary";

function validYear(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 1900 && value <= 2200;
}

// A batch filename can only suggest a year. Never use a booking URL, a
// reference embedded in another token, the device clock or file timestamps.
export function stayYearsFromFilename(name: string): number[] {
  const base = name.normalize("NFKC").replace(/(?:\w+:\/\/|www\.)\S+/gi, "").split(/[?#]/)[0]!;
  const years = new Set([...base.matchAll(/(?<![\p{L}\d])((?:19|20|21)\d{2})(?![\p{L}\d])/gu)].map(m => Number(m[1])));
  return [...years];
}

export function stayYearFromFilename(name: string): number | undefined {
  const years = stayYearsFromFilename(name);
  return years.length === 1 ? years[0] : undefined;
}

type Point = { month: number; day: number; year?: number };
type Range = { start: Point; end: Point };
type Order = "md" | "dm";

function point(value: string, order: Order): Point | undefined {
  const iso = value.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?: 00:00)?$/);
  const numeric = value.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?$/);
  if (!iso && !numeric) return;
  const year = Number(iso?.[1] ?? numeric?.[3] ?? 0);
  const month = Number(iso?.[2] ?? numeric?.[order === "md" ? 1 : 2]);
  const day = Number(iso?.[3] ?? numeric?.[order === "md" ? 2 : 1]);
  if ((iso || numeric?.[3]) && !validYear(year)) return;
  const result = { year: year || undefined, month, day };
  return isCalendarDate(isoDate(result, year || 2000)) ? result : undefined;
}

function isoDate(p: Point, year: number) {
  return [year, String(p.month).padStart(2, "0"), String(p.day).padStart(2, "0")].join("-");
}

function readRange(raw: string, order: Order): Range | undefined {
  const value = raw.trim().normalize("NFKC").replace(/年|月/g, "/").replace(/日/g, "");
  // Consume whole ISO dates before considering a hyphen as the delimiter.
  const parts = value.match(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?: 00:00)?|\d{1,2}[/.]\d{1,2}(?:[/.]\d{4})?)\s*(?:[-–—~〜→]|to|through)\s*(.+)$/i);
  if (!parts) return;
  const start = point(parts[1], order);
  if (!start) return;
  const end = point(/^\d{1,2}$/.test(parts[2]) ? (order === "md" ? start.month + "/" + parts[2] : parts[2] + "/" + start.month) : parts[2], order);
  if (!end) return;
  return { start, end };
}

// Only infer rollover for a winter stay. A reversed September range should
// never silently become a reservation for almost a year.
function resolve({ start, end }: Range, year?: number) {
  const offset = Number(start.month >= 11 && end.month <= 2);
  const first = start.year ?? (end.year ? end.year - offset : year);
  if (!validYear(first)) return;
  const last = end.year ?? first + offset;
  if (!validYear(last)) return;
  const checkIn = isoDate(start, first), checkOut = isoDate(end, last);
  if (!isCalendarDate(checkIn) || !isCalendarDate(checkOut) || checkIn >= checkOut) return;
  return { checkIn, checkOut };
}

export function applyStayYear(item: ImportItem, year: number): ImportItem {
  if (item.kind !== "hotel" || !item.stayRange || !validYear(year)) return item;
  const range = readRange(item.stayRange, "md");
  if (!range || range.start.year || range.end.year) return item;
  const dates = resolve(range, year);
  if (!dates) return item;
  const next = { ...item, ...dates, yearRequired: false };
  // A yearless February stay can resolve to one extra night on leap years.
  const nights = nightCount(item.notes.match(/^Nights: (.+)$/im)?.[1]);
  if (Number.isFinite(nights) && nights !== daysBetween(dates.checkIn, dates.checkOut) && !item.notes.includes("verify nights")) {
    next.optionalPlan = true;
    next.notes = "Check original: verify nights against the dates.\n" + item.notes;
  }
  return next;
}

const aliases = {
  hotel: ["hotel", "hotelname", "property", "propertyname", "accommodation", "lodging", "ホテル", "ホテル名", "宿泊先", "住宿"],
  city: ["city", "town", "destination", "location", "都市", "城市"],
  range: ["dates", "date", "daterange", "stay", "staydates", "宿泊日", "日付", "日期"],
  start: ["checkin", "checkindate", "arrival", "arrivaldate", "チェックイン", "入住日期"],
  end: ["checkout", "checkoutdate", "departure", "departuredate", "チェックアウト", "退房日期"],
  nights: ["nights", "ofnights", "numberofnights", "night", "泊数", "晚數"],
  rooms: ["rooms", "ofrooms", "numberofrooms", "室数"],
  room: ["roomtype", "roomcategory", "部屋タイプ"],
  breakfast: ["breakfast", "breakfastincluded", "朝食"],
  code: ["confirmation", "confirmationnumber", "confirmationcode", "bookingreference", "reservationnumber", "予約番号"],
  status: ["status", "bookingstatus", "reservationstatus"],
};
type Field = keyof typeof aliases;
type Header = Partial<Record<Field, string>>;
type Row = Partial<Record<Field, string>>;

// The Office decoder emits each visible cell as "B: value | ". Honor column
// letters so omitted, hidden and formula cells cannot shift subsequent fields.
function cells(line: string) {
  const values = new Map<string, string>();
  for (const [index, token] of line.split("|").entries()) {
    const part = token.trim();
    if (!part) continue;
    const match = /^([A-Z]{1,3}):\s*(.*)$/.exec(part);
    const column = match?.[1] ?? String(index);
    if (values.has(column)) return new Map<string, string>();
    values.set(column, match?.[2] ?? part);
  }
  return values;
}

function headers(values: Map<string, string>) {
  const found: Header = {};
  for (const [column, value] of values) {
    const label = value.normalize("NFKC").toLowerCase().replace(/[\s#?_.()-]/g, "");
    const key = (Object.keys(aliases) as Field[]).find(k => aliases[k].includes(label));
    if (key) {
      if (found[key]) return;
      found[key] = column;
    }
  }
  if (found.hotel && (found.range || (found.start && found.end))) return found;
}

function rawDates(row: Row) {
  return row.start && row.end ? row.start + "–" + row.end : row.range ?? "";
}

function nightCount(value?: string) {
  // Numeric spreadsheet cells can serialize whole counts with trailing zeros.
  // Do not round fractional nights or accept a numeric prefix of a price.
  return Number(value?.match(/^(\d{1,3})(?:\.0+)?(?:\s*nights?|泊)?$/i)?.[1]);
}

function hasStayEvidence(row: Row) {
  // A worksheet can continue below the stays with unrelated payment tables.
  // A blank separator alone isn't a boundary: more stays may follow it.
  const dates = [row.range, row.start, row.end].filter(Boolean).join(" ").normalize("NFKC");
  if (readRange(rawDates(row), "md") || readRange(rawDates(row), "dm")) return true;
  // Keep incomplete or malformed dates for explicit review.
  if (/\d\s*[/年月-]\s*\d/.test(dates)) return true;
  if (/\d/.test(dates) && /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(dates)) return true;
  if (dates && usable(dates)) return false;
  return nightCount(row.nights) > 0 || /^[1-9]\d{0,2}(?:\.0+)?(?:\s*rooms?|室)?$/i.test(row.rooms ?? "");
}

function matchesNights(range: Range, nights: number) {
  // Yearless stays that cross February can have two possible durations.
  return [2000, 2001, 1999].some(y => {
    const dates = resolve(range, y);
    return dates && daysBetween(dates.checkIn, dates.checkOut) === nights;
  });
}

function tableOrder(rows: Row[]) {
  const orders = new Set<Order>();
  const durations = new Set<Order>();
  for (const row of rows) {
    const raw = rawDates(row);
    const md = readRange(raw, "md"), dm = readRange(raw, "dm");
    if (!!md !== !!dm) orders.add(md ? "md" : "dm");
    else if (md && dm && row.nights) {
      const nights = nightCount(row.nights);
      const a = matchesNights(md, nights), b = matchesNights(dm, nights);
      if (a !== b) durations.add(a ? "md" : "dm");
    }
  }
  // A contradictory night count must not override unambiguous printed dates.
  const evidence = orders.size ? orders : durations;
  return evidence.size === 1 ? [...evidence][0] : undefined;
}

// Year applies to the first stay of each source. Do not advance another
// workbook just because it was uploaded next to a December itinerary.
export function applyStayYears(items: ImportItem[], year: number): ImportItem[] {
  if (!validYear(year)) return items;
  const previous = new Map<string, { month: number; year: number }>();
  return items.map(item => {
    if (item.kind !== "hotel" || !item.stayRange) return item;
    const range = readRange(item.stayRange, "md");
    if (!range || range.start.year || range.end.year) return item;
    const key = item.attachmentDocumentId ?? item.sourceDocumentId ?? String(item.sourceIndex ?? "");
    const last = previous.get(key);
    const next = last && last.month >= 11 && range.start.month <= 2 ? last.year + 1 : last?.year ?? year;
    previous.set(key, { month: range.start.month, year: next });
    return applyStayYear(item, next);
  });
}

function usable(value?: string) {
  return value && !/https?:|www\.|@|^\s*[=+]|^(?:n\/?a|none|tbd|pending|-+|\?+)$/i.test(value) ? value : undefined;
}

function details(row: Row) {
  const breakfast = row.breakfast;
  const meal = /^(?:true|1|yes)$/i.test(breakfast ?? "") ? "Yes" :
    /^(?:false|0|no)$/i.test(breakfast ?? "") ? "No" : usable(breakfast);
  return [
    usable(row.nights) && "Nights: " + row.nights,
    usable(row.rooms) && "Rooms: " + row.rooms,
    usable(row.room) && "Room type: " + row.room,
    meal && "Breakfast: " + meal,
    usable(row.status) && "Status: " + row.status,
  ].filter(Boolean).join("\n").slice(0, 1000);
}

function lodging(row: Row, order: Order | undefined, yearHint: number | undefined): ImportItem {
  const item = blankImportItem({ kind: "hotel", title: row.hotel!.slice(0, 160),
    city: usable(row.city)?.slice(0, 80) ?? null, notes: details(row) });
  const code = usable(row.code);
  const status = row.status ?? "";
  const uncertain = /cancel|waitlist|tentative|optional|unconfirmed|not booked|pending|proposed|hold|alternate/i.test(status);
  if (!uncertain && code && /^[a-z0-9][a-z0-9_-]{3,39}$/i.test(code) && /\d/.test(code) && !/^0+$/.test(code)) item.confirmation = code;
  item.proposedStay = uncertain || (!item.confirmation && !/^(?:booked|confirmed|予約済み?)$/i.test(status));
  const problems: string[] = [];
  if (uncertain) {
    problems.push("verify the lodging status");
    if (code) item.notes = [item.notes, "Reference: " + code.slice(0, 80)].filter(Boolean).join("\n");
  }
  const raw = rawDates(row);
  const md = readRange(raw, "md"), dm = readRange(raw, "dm");
  const ambiguous = !order && md && dm && (md.start.month !== dm.start.month || md.end.month !== dm.end.month);
  const range = order === "md" ? md : order === "dm" ? dm : md ?? dm;
  if (ambiguous || !range) {
    problems.push(ambiguous ? "confirm month/day order" : "enter both stay dates");
    if (raw && /^[\d\s/.:–—~〜→年月日-]+$/.test(raw)) item.notes = ["Dates: " + raw.slice(0, 80), item.notes].filter(Boolean).join("\n");
  } else {
    const { start, end } = range;
    if (start.year || end.year) {
      const dates = resolve(range);
      if (dates) Object.assign(item, dates);
      else problems.push("check date order");
    } else if (resolve(range, 2000) || resolve(range, 1999)) {
      item.stayRange = start.month + "/" + start.day + "-" + end.month + "/" + end.day;
      item.yearRequired = true;
      if (yearHint) item.yearHint = yearHint;
    } else problems.push("check date order");
    if (usable(row.nights) && !matchesNights(range, nightCount(row.nights))) problems.push("verify nights against the dates");
    if (row.range && (row.start || row.end) && row.range !== raw) {
      const other = readRange(row.range, order ?? "md");
      if (!other || JSON.stringify(range) !== JSON.stringify(other)) problems.push("compare both date columns");
    }
  }
  if (problems.length) {
    item.optionalPlan = true;
    item.notes = ["Check original: " + problems.join(", ") + ".", item.notes].filter(Boolean).join("\n");
  }
  return item;
}

export function parseHotelSheet(text: string, dates: ImportDateContext, hint?: number):
  { items: ImportItem[]; warnings: string[] } | null {
  const tables: Row[][] = [];
  let header: Header | undefined;
  let skipped = false;
  let overflow = false;
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^--- Attachment \d+ ---$/.test(line.trim())) continue;
    if (/^Sheet:\s*/i.test(line.trim())) { header = undefined; continue; }
    const values = cells(line);
    const columns = headers(values);
    if (columns) {
      header = columns;
      tables.push([]);
      continue;
    }
    if (!header) { skipped = true; continue; }
    const row: Row = {};
    for (const [key, column] of Object.entries(header)) {
      const value = values.get(column);
      if (value) row[key as Field] = value;
    }
    const hotel = usable(row.hotel);
    if (!hotel || !/\p{L}/u.test(hotel) || /^(?:total|subtotal|grand total|hotel|tba|unknown|tbd hotel|hotel\s*\(?tbd\)?)$/i.test(hotel) ||
        !hasStayEvidence(row)) {
      skipped = true;
      continue;
    }
    if (row.nights) row.nights = row.nights.replace(/^(\d{1,3})\.0+$/, "$1");
    if (row.rooms) row.rooms = row.rooms.replace(/^(\d{1,3})\.0+$/, "$1");
    if (++count > IMPORT_ITEM_MAX) { overflow = true; break; }
    tables[tables.length - 1]!.push(row);
  }
  if (!count) return null;
  const warnings: string[] = [];
  const tripYear = dates.windowStart ? Number(dates.windowStart.slice(0, 4)) : dates.tripYear ?? undefined;
  const years = new Set([hint, tripYear].filter(validYear));
  const year = years.size === 1 ? [...years][0] : undefined;
  const items = tables.flatMap(rows => {
    const order = tableOrder(rows);
    return rows.map(row => lodging(row, order, year));
  });
  if (items.some(item => item.yearRequired)) warnings.push(years.size > 1
    ? "Year hints disagree. Confirm the year for the first stay."
    : "Confirm the year for stays without a printed year.");
  if (items.some(item => item.optionalPlan)) warnings.push("Check flagged stays against the original before selecting them.");
  if (skipped) warnings.push("Check other rows and sheets separately. Some entries may be missing.");
  if (overflow) warnings.push("Only the first " + IMPORT_ITEM_MAX + " stays are shown. Review the remaining rows separately.");
  return { items, warnings };
}
