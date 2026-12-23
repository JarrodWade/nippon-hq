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
  const raw = jpySplits.map((jpy) => Math.round(((jpy / totalJpy) * totalUsd) * 100) / 100);
  const drift = Math.round((totalUsd - raw.reduce((sum, n) => sum + n, 0)) * 100) / 100;
  raw[raw.length - 1] = Math.round((raw[raw.length - 1] + drift) * 100) / 100;
  return raw;
}

export function lineItemsTotal(lineItems: { amountJpy: number }[], taxJpy: number): number {
  return lineItems.reduce((sum, item) => sum + item.amountJpy, 0) + taxJpy;
}
