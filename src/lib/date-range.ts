import { isCalendarDate } from "./dates";

export type DateRange = {
  start: string;
  end: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function calendarDate(year: number, month: number, day: number): string | null {
  const value = `${year}-${pad2(month)}-${pad2(day)}`;
  return isCalendarDate(value) ? value : null;
}

export function parseYearMonth(value: string): { year: number; month: number } | null {
  if (!isCalendarDate(value)) return null;
  return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) };
}

/** First of the trip month, using next year when that month has already passed. */
export function monthHintDate(month: number | null | undefined, now = new Date()): string | null {
  if (!month || month < 1 || month > 12) return null;
  const yearNow = now.getUTCFullYear();
  const monthNow = now.getUTCMonth() + 1;
  const year = month < monthNow ? yearNow + 1 : yearNow;
  return calendarDate(year, month, 1);
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Sunday-start month grid. Empty leading and trailing cells are null. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = calendarDate(year, month, 1);
  if (!first) return [];
  const weekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: weekday }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(calendarDate(year, month, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * First tap sets start and clears end. Second tap sets end, swapping if needed.
 * A tap after a complete range starts a new selection.
 */
export function applyRangeTap(current: DateRange, tapped: string): DateRange {
  if (!isCalendarDate(tapped)) return current;
  if (!current.start || current.end) {
    return { start: tapped, end: "" };
  }
  if (tapped < current.start) {
    return { start: tapped, end: current.start };
  }
  return { start: current.start, end: tapped };
}

export function dateInRange(date: string, start: string, end: string): boolean {
  if (!start || !end) return false;
  const from = start < end ? start : end;
  const to = start < end ? end : start;
  return date >= from && date <= to;
}
