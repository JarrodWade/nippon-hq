import { createHash } from "node:crypto";
import type { ExpensePayload } from "./contract";

export class TrackerSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrackerSendError";
  }
}

function joinNames(names: string[]): string {
  if (names.length === 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function cleanWhat(text: string): string {
  return text
    .replace(/[¥$€£]\s*[\d,]+(?:\.\d+)?/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:JPY|USD|EUR|yen)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** One payment line a person can copy. Confirming does not send this off the app. */
export function formatPaymentNote(payload: ExpensePayload): string {
  const date = payload.date.trim();
  const what = cleanWhat(payload.description || payload.merchant.name || "Expense") || "Expense";
  const amount = `${Math.trunc(payload.totalJpy)} JPY`;
  const others = payload.participants.map((name) => name.trim()).filter((name) => name && name !== payload.paidBy);
  const withPeople = others.length > 0 ? ` with ${joinNames(others)}` : "";
  const paidBy = payload.paidBy.trim();
  const paid = paidBy ? `, ${paidBy} paid` : "";
  return `${date} ${what}${withPeople} ${amount}${paid}`.replace(/\s+/g, " ").trim();
}

export function requestIdFor(expenseId: string, text: string): string {
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
  return `nhq-${expenseId}-${hash}`.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
}

/** Outbound tracker send is disabled. Confirm stays local; Copy JSON is the handoff. */
export async function sendToTracker(): Promise<void> {
  throw new TrackerSendError("Payment tracker send is disabled");
}
