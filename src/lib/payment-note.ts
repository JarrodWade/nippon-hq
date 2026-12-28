import type { ExpensePayload } from "./contract";
import { isCalendarDate } from "./dates";

// Receipt text can contain identifiers. Drop the whole affected field instead
// of trying to preserve fragments of a card, contact detail or credential.
function publicField(raw: string): string {
  const text = raw.normalize("NFKC").replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  if (/(?:\d[ .()\-]*){9,}|@|https?:|www\.|vpt_|\b(?:password|passcode|pin|cvv|cvc|secret|bearer|token|api[ _-]?key|passport|iban|account number)\b|暗証番号|パスワード/i.test(text)) return "";
  return text;
}

function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return names.slice(0, -1).join(", ") + ", and " + names[names.length - 1];
}

/** Used by both the on-screen disclosure and the server. Never include raw
 * receipt lines, notes, FX quotes, internal metadata or individual shares. */
export function formatPaymentNote(payload: ExpensePayload, sender = payload.submittedBy): string {
  if (payload.schema !== "nippon-hq.expense.v1" || (payload.currency ?? "JPY") !== "JPY") return "";
  const date = payload.date.trim();
  if (!isCalendarDate(date) || !Number.isSafeInteger(payload.totalJpy) || payload.totalJpy <= 0) return "";
  const description = publicField(payload.description) || publicField(payload.merchant.name);
  const what = description
    .replace(/[¥$€£]\s*[\d,]+(?:\.\d+)?/g, " ")
    .replace(/\b\d+(?:[.,]\d+)*\s*(?:JPY|USD|EUR|yen|円)/gi, " ")
    .replace(/\s+/g, " ")
    .trim() || "Expense";
  // The tracker already includes the sender as “You”. A different payer can still share the bill.
  const self = publicField(sender);
  const others = [...new Set(payload.participants.map(publicField).filter(name => name && name !== self))];
  const withPeople = others.length ? " with " + joinNames(others) : "";
  return date + " " + what + withPeople + " " + payload.totalJpy + " JPY";
}
