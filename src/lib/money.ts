export const FALLBACK_JPY_PER_USD = 150;
export const FALLBACK_USD_PER_JPY = 1 / FALLBACK_JPY_PER_USD;

export function splitEqual(total: number, count: number): number[] {
  if (count <= 0) return [];
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(Math.trunc(total));
  const base = Math.floor(abs / count);
  let remainder = abs - base * count;
  const parts = Array.from({ length: count }, () => base);
  for (let i = 0; i < parts.length && remainder > 0; i += 1) {
    parts[i] += 1;
    remainder -= 1;
  }
  return parts.map((n) => n * sign);
}

export function usdFromJpy(jpy: number, usdPerJpy: number): number {
  return Math.round(jpy * usdPerJpy * 100) / 100;
}

export function splitUsd(jpySplits: number[], totalUsd: number): number[] {
  if (jpySplits.length === 0) return [];
  const totalJpy = jpySplits.reduce((sum, n) => sum + n, 0);
  if (totalJpy === 0) {
    const even = splitEqual(Math.round(totalUsd * 100), jpySplits.length);
    return even.map((cents) => cents / 100);
  }
  // Allocate rounded cumulative cents. A zero share stays zero even when
  // rounding several other shares would otherwise overdraw the final one.
  const cents = Math.round(totalUsd * 100);
  let jpySoFar = 0;
  let allocated = 0;
  return jpySplits.map(jpy => {
    jpySoFar += jpy;
    const through = Math.round((jpySoFar / totalJpy) * cents);
    const amount = through - allocated;
    allocated = through;
    return amount / 100;
  });
}

export type ExpenseCurrency = "JPY" | "USD";

// Only pre-currency bootstrap data omits this field. Explicit null is unsupported.
export function expenseCurrency(trip?: { name: string; currency?: ExpenseCurrency | null }): ExpenseCurrency | null {
  if (!trip) return null;
  if (trip.currency === undefined) return "JPY";
  return trip.currency === "USD" || trip.currency === "JPY" ? trip.currency : null;
}

export function parseMinor(value: string, currency: ExpenseCurrency): number {
  const text = value.trim();
  if (currency === "JPY") return /^-?\d+$/.test(text) ? Number(text) : NaN;
  const match = /^(-?)(\d+)(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return NaN;
  const cents = Number(match[1] + match[2] + (match[3] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : NaN;
}

export function formatMinor(amount: number, currency: ExpenseCurrency): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency })
    .format(currency === "USD" ? amount / 100 : amount);
}
