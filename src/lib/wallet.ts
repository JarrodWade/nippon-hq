export type Purchase = {
  id: string;
  shop: string;
  purchased: string;
  currency: "JPY" | "USD";
  // Whole yen or cents. A missing amount must never look like a zero purchase.
  amount: number | null;
  taxFree: boolean;
  photos: number;
  revision: string;
};
export type Wallet = { receipts: Purchase[]; version: string; usdPerYen: number | null };

export function parseAmount(input: string, currency: Purchase["currency"]) {
  const value = input.trim();
  if (!value) return null;
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match || (currency === "JPY" && match[2])) return NaN;
  const units = Number(match[1].replaceAll(",", ""));
  const amount = currency === "JPY" ? units : units * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return amount <= 2_147_483_647 ? amount : NaN;
}

export function price(amount: number, currency: Purchase["currency"]) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(currency === "JPY" ? amount : amount / 100);
}

export function runningTotal({ receipts, usdPerYen }: Wallet) {
  const sums = new Map<Purchase["currency"], number>();
  let missing = 0;
  for (const { currency, amount } of receipts) {
    if (amount === null) missing++;
    else sums.set(currency, (sums.get(currency) ?? 0) + amount);
  }
  const parts = Array.from(sums, ([currency, amount]) => price(amount, currency));
  if (sums.size === 1 && sums.has("JPY") && usdPerYen) {
    parts.push("≈ " + price(Math.round(sums.get("JPY")! * usdPerYen * 100), "USD"));
  }
  if (missing) parts.push(missing + " without an amount");
  return parts.join(" · ");
}
