import { isDeepStrictEqual } from "node:util";
import type { AiEvidence, AiStatus } from "./ai-health-types";
import type { ExpensePayload, ImportItem } from "./contract";
import { isCalendarDate } from "./dates";

// JSON.parse errors can include part of the reply. Never propagate those
// messages into the route logger or a document's extraction error.
export function parseProposalJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function failureStatus(error: unknown): AiStatus {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 429) return "limited";
  if ((error as {code?: unknown} | null)?.code === "INVALID_MODEL_OUTPUT") return "invalid";
  if (error instanceof SyntaxError || status === 400 || status === 422) return "invalid";
  if (status === 409) return "blocked";
  return "failed";
}

function amounts(p: ExpensePayload) {
  return p.currency === "USD"
    ? { total: p.totalCents, tax: p.taxCents, shares: p.splits.map(s => s.cents), lines: p.lineItems.map(l => l.amountCents) }
    : { total: p.totalJpy, tax: p.taxJpy, shares: p.splits.map(s => s.jpy), lines: p.lineItems.map(l => l.amountJpy) };
}

// Only compare integer minor units. Line amounts are extended totals. Tax may
// already be included. An unitemized note can only be checked against its split.
export function expenseChecks(p: ExpensePayload): AiEvidence {
  const { total, tax, shares, lines } = amounts(p);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + BigInt(x), 0n);
  const valid = [total, tax, ...shares, ...lines].every(Number.isSafeInteger) &&
    total > 0 && tax >= 0 && tax <= total && shares.every(s => s >= 0);
  const balanced = valid && shares.length === p.participants.length && sum(shares) === BigInt(total) &&
    (!lines.length || sum(lines) === BigInt(total) || sum(lines) + BigInt(tax) === BigInt(total));
  return { balanced, lineItems: lines.length, hasTax: tax > 0, dateValid: isCalendarDate(p.date) };
}

export function expenseChanges(before: ExpensePayload, after: ExpensePayload): AiEvidence {
  const a = amounts(before), b = amounts(after);
  return { edited: true, amountChanged: a.total !== b.total, taxChanged: a.tax !== b.tax,
    dateChanged: before.date !== after.date, linesChanged: !isDeepStrictEqual(before.lineItems, after.lineItems),
    splitChanged: !isDeepStrictEqual(before.splits, after.splits) || before.paidBy !== after.paidBy };
}

export function proposalChecks(items: ImportItem[], issues: number, missing: number, truncated: boolean): AiEvidence {
  const count = (kind: ImportItem["kind"]) => items.filter(i => i.kind === kind).length;
  return { proposal: true, items: items.length, flights: count("flight"), trains: count("train"),
    stays: count("hotel"), activities: count("idea"), issues, missing,
    verified: !!items.length && !issues && !missing && !truncated };
}

// Match as multisets. Deselecting or reordering proposals isn't an edit.
// Ignore UI default roster expansion, source bookkeeping and new link choices.
export function reviewChanges(original: ImportItem[], selected: ImportItem[]): AiEvidence {
  const details = ({ participantIds, sourceDocumentId, targetId, sourceIndex, ...rest }: ImportItem) => rest;
  const pending = original.map(details);
  const changed = selected.filter(item => {
    const value = details(item);
    const index = pending.findIndex(d => isDeepStrictEqual(d, value));
    if (index < 0) return true;
    pending.splice(index, 1);
    return false;
  });
  const kinds = pending.map(i => i.kind + ":" + i.category);
  return { edited: changed.length, categoryChanged: changed.some(i => {
    const index = kinds.indexOf(i.kind + ":" + i.category);
    if (index < 0) return true;
    kinds.splice(index, 1);
    return false;
  }), skipped: Math.max(0, original.length - selected.length) };
}
