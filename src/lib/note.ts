import { parseMinor, type ExpenseCurrency } from "./money";

export type ParsedNote = ({ totalJpy: number } | { totalCents: number }) & {
  description: string;
  paidBy: string;
  participants: string[];
  includePayer: boolean;
};

export function incompatibleCurrency(text: string, currency: ExpenseCurrency): boolean {
  if (/[€£₩]|\b(?:EUR|GBP|KRW|TWD|NTD|CAD|AUD|CNY|HKD)\b|(?:NT|HK|CA|AU|C|A)\$/i.test(text)) return true;
  return currency === "JPY"
    ? /[$＄]|USD|\bdollars?\b|\d+\.\d+|\d+,\d{1,2}(?!\d)/i.test(text)
    : /[¥￥円]|JPY|\byen\b/i.test(text);
}

function parseAmount(text: string, currency: ExpenseCurrency): number | null {
  if (incompatibleCurrency(text, currency)) return null;
  const explicit = currency === "USD"
    ? /(?:US\$|\$|USD)\s*([\d,.]+)|([\d,.]+)\s*(?:USD|dollars?\b)/gi
    : /(?:¥|￥|yen|JPY)\s*([\d,.]+)|([\d,.]+)\s*(?:yen|円|JPY)/gi;
  const matches = [...text.matchAll(explicit)];
  if (matches.length > 1) return null;
  const match = matches[0];
  const raw = match ? match[1] ?? match[2] : text.match(/\b(?:covered|paid|spent)\s+([\d,.]+)(?![\d/:-])/i)?.[1];
  if (!raw) return null;
  const amount = raw.replace(/[.,]$/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)) return null;
  if (!match && currency === "JPY" && amount.length < 3) return null;
  const minor = parseMinor(amount.replace(/,/g, ""), currency);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

function namesFrom(text: string, members: string[], me: string): { participants: string[]; includePayer: boolean } {
  const found = new Set<string>();
  for (const name of members) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(text)) found.add(name);
  }
  const excludeMe = /\b(?:without me|excluding me)\b/i.test(text);
  if (!found.size && (excludeMe || !/\b(me|myself|alone|solo)\b/i.test(text))) {
    for (const member of [me, ...members]) found.add(member);
  }
  if (/\b(me|myself|alone|solo|with)\b/i.test(text)) found.add(me);
  if (excludeMe) found.delete(me);
  return { participants: [...found], includePayer: found.has(me) };
}

export function parseExpenseNote(text: string, me: string, members: string[], currency: ExpenseCurrency = "JPY"): ParsedNote | null {
  const amount = parseAmount(text, currency);
  if (amount === null) return null;
  const { participants, includePayer } = namesFrom(text, members, me);
  const descMatch = text.match(/\bfor\s+(.+?)(?:\s+for\s+|\s*$)/i);
  let description = "Expense";
  const category = text.match(/\b(gas|fuel|ramen|sushi|dinner|lunch|breakfast|taxi|train|ticket|hotel|coffee)\b/i);
  if (category) description = category[1][0].toUpperCase() + category[1].slice(1).toLowerCase();
  else if (descMatch) description = descMatch[1].replace(/\b(me|myself)\b/gi, "").replace(/,/g, " ").trim() || "Expense";
  return {
    ...(currency === "USD" ? { totalCents: amount } : { totalJpy: amount }),
    description,
    paidBy: me,
    participants: participants.length > 0 ? participants : [me],
    includePayer,
  };
}
