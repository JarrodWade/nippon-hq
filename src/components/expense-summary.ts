/**
 * EXP-SUM-1 · contract version 1
 *
 * Matches GET /api/expenses/summary response shape:
 *   { summary: ExpenseSummary }
 *
 * ExpensesView loads this from the live endpoint. Tests can pass
 * `summaryOverride` to skip the request.
 *
 * Counting rules:
 * - Effective status `logged`, `sent`, or `sending`: counts in logged totals only.
 * - Effective status `failed` (including expired `sending` retry): counts in both
 *   logged totals and `failedCount`.
 * - Effective status `draft`: counts in `draftCount` only.
 * - Effective status `discarded`: counts in none of the five fields.
 */
export type ExpenseSummary = {
  nativeUsdCents?: number;
  loggedCount: number;
  loggedTotalJpy: number;
  loggedTotalUsd: number;
  draftCount: number;
  failedCount: number;
};

export type ExpenseSummaryResponse = {
  summary: ExpenseSummary;
};

export function isExpenseSummary(value: unknown): value is ExpenseSummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return (
    (summary.nativeUsdCents === undefined || Number.isSafeInteger(summary.nativeUsdCents)) &&
    typeof summary.loggedCount === "number" &&
    Number.isFinite(summary.loggedCount) &&
    typeof summary.loggedTotalJpy === "number" &&
    Number.isFinite(summary.loggedTotalJpy) &&
    typeof summary.loggedTotalUsd === "number" &&
    Number.isFinite(summary.loggedTotalUsd) &&
    typeof summary.draftCount === "number" &&
    Number.isFinite(summary.draftCount) &&
    typeof summary.failedCount === "number" &&
    Number.isFinite(summary.failedCount)
  );
}

export function formatSummaryJpy(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) || 0 : 0;
  return `¥${safe.toLocaleString("en-US")}`;
}

export function formatSummaryUsd(amount: number): string {
  const safe = Number.isFinite(amount) && Math.abs(amount) >= 0.005 ? amount : 0;
  return `$${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatStopBadgeCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return safe > 99 ? "99+" : String(safe).padStart(2, "0");
}

export function formatDeliveryIssueNote(failedCount: number): string | null {
  if (!Number.isFinite(failedCount) || failedCount <= 0) return null;
  const count = Math.trunc(failedCount);
  return count === 1
    ? "Includes 1 delivery issue"
    : `Includes ${count} delivery issues`;
}
