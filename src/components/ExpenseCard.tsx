"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Expense, ExpensePayload } from "@/lib/contract";
import { useParams } from "next/navigation";
import { isCalendarDate } from "@/lib/dates";
import { expenseCurrency, formatMinor, parseMinor, splitEqual } from "@/lib/money";
import { formatPaymentNote } from "@/lib/payment-note";
import { TRACKER_CONFIRM_DISCLOSURE, trackerTripUrl } from "@/lib/tracker-copy";
import { apiJson } from "./api";
import { useTrip } from "./TripProvider";

// Keep view arithmetic in whole yen or cents. USD has no conversion quote.
function cardAmounts(p: ExpensePayload) {
  if (p.currency === "USD") return {
    ...p, total: p.totalCents, tax: p.taxCents, totalUsd: null, fx: null,
    lineItems: p.lineItems.map(li => ({ ...li, amount: li.amountCents })),
    splits: p.splits.map(s => ({ ...s, share: s.cents, usd: null })),
  };
  return {
    ...p, total: p.totalJpy, tax: p.taxJpy,
    lineItems: p.lineItems.map(li => ({ ...li, amount: li.amountJpy })),
    splits: p.splits.map(s => ({ ...s, share: s.jpy })),
  };
}

function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate || "No date";
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const month = SHORT_MONTHS[monthIdx];
  return month && day > 0 ? `${month} ${day}` : isoDate;
}

function isSettledStatus(status: Expense["status"]): boolean {
  return status === "sent" || status === "logged" || status === "discarded";
}

function cardStartsOpen(expense: Expense, connected: boolean): boolean {
  if (!isSettledStatus(expense.status)) return true;
  return connected && Boolean(expense.canSendToTracker) && expense.status === "logged";
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

type LineItemDraft = {
  original: string;
  translated: string;
  quantity: string;
  amount: string;
};

type SplitDraft = {
  name: string;
  share: string;
};

function statusBadge(status: Expense["status"]): {
  label: string;
  dotClass: string;
  className: string;
} {
  switch (status) {
    case "draft":
      return {
        label: "Draft",
        dotClass: "bg-[var(--amber-ink)]",
        className: "border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber-ink)]",
      };
    case "sending":
      return {
        label: "Sending…",
        dotClass: "bg-[var(--osaka)]",
        className: "border-[var(--osaka)]/30 bg-[var(--osaka)]/10 text-[var(--osaka)]",
      };
    case "sent":
      return {
        label: "Sent",
        dotClass: "bg-[var(--success)]",
        className: "border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]",
      };
    case "logged":
      return {
        label: "Logged",
        dotClass: "bg-[var(--success)]",
        className: "border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]",
      };
    case "failed":
      return {
        label: "Check delivery",
        dotClass: "bg-[var(--danger)]",
        className: "border-[var(--danger)]/40 bg-[var(--danger-bg)] text-[var(--danger)]",
      };
    case "discarded":
      return {
        label: "Discarded",
        dotClass: "bg-[var(--ink-muted)]",
        className: "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]",
      };
  }
}

export function ExpenseCard({
  expense: initialExpense,
  expenseId,
  onChange,
  showSentHint = true,
}: {
  expense?: Expense;
  expenseId?: string;
  onChange?: (updated: Expense) => void;
  showSentHint?: boolean;
}) {
  const { bootstrap, upsertExpenseLocal, showToast, refresh } = useTrip();
  const { tripId } = useParams<{ tripId: string }>();
  const trackerUrl = trackerTripUrl(tripId);
  const [expense, setExpense] = useState<Expense | null>(initialExpense ?? null);
  const currency = expense?.payload.currency ?? "JPY";
  const usd = currency === "USD";
  const trackerEnabled = !usd && expenseCurrency(bootstrap?.trip) === "JPY";
  const connected = trackerEnabled && bootstrap?.status.tracker === "live";
  const amountText = (value: number) => usd ? (value / 100).toFixed(2) : String(value);
  const parse = (value: string) => parseMinor(value, currency);
  const format = (value: number) => formatMinor(value, currency);
  const note = expense?.trackerNote ?? (expense ? formatPaymentNote(expense.payload, bootstrap?.me?.name) : "");
  const validBill = expense?.payload.currency === "USD"
    ? expense.payload.totalCents > 0 && isCalendarDate(expense.payload.date)
    : Boolean(note);
  const [loading, setLoading] = useState(!initialExpense && Boolean(expenseId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(() =>
    initialExpense ? cardStartsOpen(initialExpense, connected) : false,
  );
  const initializedOpenRef = useRef(Boolean(initialExpense));
  const userToggledRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const confirmGuardRef = useRef(false);

  const [now, setNow] = useState(() => Date.now());
  const retryAt = expense?.retryAt ? Date.parse(expense.retryAt) : 0;
  useEffect(() => {
    if (!retryAt || retryAt <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(86_400_000, Math.max(1, retryAt - Date.now())));
    return () => window.clearTimeout(timer);
  }, [retryAt, now]);

  // Edit draft state
  const [description, setDescription] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [merchantOriginal, setMerchantOriginal] = useState("");
  const [date, setDate] = useState("");
  const [paidBy, setPaidBy] = useState("");
  const [participants, setParticipants] = useState<string[]>([]);
  const [customParticipant, setCustomParticipant] = useState("");
  const [totalText, setTotalText] = useState("0");
  const [taxText, setTaxText] = useState("0");
  const [notes, setNotes] = useState("");
  const [lineItems, setLineItems] = useState<LineItemDraft[]>([]);
  const [customSplitsMode, setCustomSplitsMode] = useState(false);
  const [splitDrafts, setSplitDrafts] = useState<SplitDraft[]>([]);

  useEffect(() => {
    if (initialExpense && !editing) {
      setExpense(initialExpense);
      if (!initializedOpenRef.current) {
        initializedOpenRef.current = true;
        setDetailsOpen(cardStartsOpen(initialExpense, connected));
      }
      setLoading(false);
      setLoadError(null);
    }
  }, [initialExpense, editing, connected]);

  const fetchExpense = useCallback(async (id: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiJson<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(id)}`);
      setExpense(res.expense);
      if (!initializedOpenRef.current) {
        initializedOpenRef.current = true;
        setDetailsOpen(cardStartsOpen(res.expense, connected));
      }
      upsertExpenseLocal(res.expense);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load expense.");
    } finally {
      setLoading(false);
    }
  }, [upsertExpenseLocal, connected]);

  useEffect(() => {
    if (!initialExpense && expenseId) {
      void fetchExpense(expenseId);
    }
  }, [initialExpense, expenseId, fetchExpense]);

  useEffect(() => {
    if (!expense || userToggledRef.current) return;
    if (cardStartsOpen(expense, connected)) setDetailsOpen(true);
  }, [expense, connected]);

  const startEditing = () => {
    if (!expense) return;
    const p = cardAmounts(expense.payload);
    setDescription(p.description);
    setMerchantName(p.merchant.name);
    setMerchantOriginal(p.merchant.originalName);
    setDate(p.date);
    setPaidBy(p.paidBy);
    setParticipants(p.participants);
    setCustomParticipant("");
    setTotalText(amountText(p.total));
    setTaxText(amountText(p.tax));
    setNotes(p.notes);
    setLineItems(
      p.lineItems.map((li) => ({
        original: li.original,
        translated: li.translated,
        quantity: String(li.quantity),
        amount: amountText(li.amount),
      })),
    );
    setSplitDrafts(p.splits.map((s) => ({ name: s.name, share: amountText(s.share) })));
    const equal = splitEqual(p.total, p.participants.length);
    setCustomSplitsMode(p.splits.some((s, i) => s.share !== equal[i]));
    setActionError(null);
    setDetailsOpen(true);
    setEditing(true);
  };

  const applyUpdated = (updated: Expense) => {
    setExpense(updated);
    upsertExpenseLocal(updated);
    onChange?.(updated);
  };

  const handleSaveEdit = async () => {
    if (!expense || saving) return;
    const parsedTotal = parse(totalText);
    if (!Number.isSafeInteger(parsedTotal) || parsedTotal <= 0) {
      setActionError(`Enter the full bill in ${currency}.`);
      return;
    }
    const parsedTax = parse(taxText || "0");
    if (!Number.isSafeInteger(parsedTax) || parsedTax < 0 || lineItems.some(li => !Number.isSafeInteger(parse(li.amount || "0")))) {
      setActionError(`Check the tax and item amounts in ${currency}.`);
      return;
    }
    const cleanParticipants = participants.filter((n) => n.trim().length > 0);
    if (cleanParticipants.length === 0) {
      setActionError("Select at least one person in the split.");
      return;
    }

    const cleanLineItems = lineItems
      .filter((li) => li.original.trim() || li.translated.trim() || parse(li.amount || "0") !== 0)
      .map((li) => ({
        original: li.original.trim(),
        translated: li.translated.trim(),
        quantity: Math.max(1, Number(li.quantity) || 1),
        ...(usd ? { amountCents: parse(li.amount || "0") } : { amountJpy: parse(li.amount || "0") }),
      }));

    setSaving(true);
    setActionError(null);
    try {
      const baseFields = {
        description: description.trim() || "Expense",
        merchant: {
          name: merchantName.trim(),
          originalName: merchantOriginal.trim(),
        },
        date: date.trim(),
        paidBy: paidBy.trim(),
        ...(usd ? { taxCents: parsedTax } : { taxJpy: parsedTax }),
        lineItems: cleanLineItems,
        notes: notes.trim(),
      };

      const equal = splitEqual(parsedTotal, cleanParticipants.length);
      const splits = cleanParticipants.map((name, i) => ({
        name, share: customSplitsMode ? parse(splitDrafts.find(s => s.name === name)?.share ?? "0") : equal[i],
      }));
      if (splits.some(s => !Number.isSafeInteger(s.share) || s.share < 0) ||
          splits.reduce((sum, s) => sum + s.share, 0) !== parsedTotal) {
        setActionError("Enter shares that add up to the full bill.");
        return;
      }
      const res = await apiJson<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(expense.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          expectedRevision: expense.revision,
          payload: {
            ...baseFields, participants: cleanParticipants,
            ...(usd ? { totalCents: parsedTotal } : { totalJpy: parsedTotal }),
            splits: splits.map(({ name, share }) => usd ? { name, cents: share } : { name, jpy: share }),
          },
        }),
      });
      applyUpdated(res.expense);
      setEditing(false);
      showToast("Expense draft saved");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save draft.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async (sendOnly = false) => {
    if (!expense || !bootstrap || confirmGuardRef.current || confirming) return;
    const expectedNote = note;
    if (!validBill || (connected && expectedNote.length > 4000)) return;
    confirmGuardRef.current = true;
    setConfirming(true);
    setActionError(null);
    try {
      const res = await apiJson<{ expense: Expense }>(
        `/api/expenses/${encodeURIComponent(expense.id)}/${sendOnly ? "tracker" : "confirm"}`,
        {
          method: "POST",
          body: JSON.stringify(sendOnly ? { expectedNote } : { expectedNote, expectedRevision: expense.revision, sendToTracker: connected }),
        },
      );
      applyUpdated(res.expense);
      if (res.expense.status === "sent") {
        showToast("A draft is waiting for review in the payment tracker.");
      } else if (res.expense.status === "logged") {
        showToast("Expense logged in Nippon HQ.");
      } else if (res.expense.status === "failed") {
        showToast("Logged here. Check tracker delivery.", { tone: "error" });
        void refresh();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not check the expense. Please try again.");
      void refresh();
    } finally {
      setConfirming(false);
      confirmGuardRef.current = false;
    }
  };

  const handleDiscard = async () => {
    if (!expense || discarding) return;
    setDiscarding(true);
    setActionError(null);
    try {
      const res = await apiJson<{ expense: Expense }>(
        `/api/expenses/${encodeURIComponent(expense.id)}/discard`,
        { method: "POST", body: JSON.stringify({ expectedRevision: expense.revision }) },
      );
      applyUpdated(res.expense);
      setEditing(false);
      showToast("Expense discarded");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not discard expense.");
      void refresh();
    } finally {
      setDiscarding(false);
    }
  };

  const handleCopyNote = async () => {
    if (!expense) return;
    if (!note) return;
    const ok = await copyText(note);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      showToast("Could not copy the note. Select the text to copy it manually.", { tone: "error" });
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4" aria-busy="true">
        <div className="h-4 w-32 animate-pulse rounded bg-[var(--border)]" />
        <div className="mt-2.5 h-8 w-44 animate-pulse rounded bg-[var(--border)]" />
        <div className="mt-3 h-10 w-full animate-pulse rounded-xl bg-[var(--border)]" />
      </div>
    );
  }

  if (loadError || !expense) {
    return (
      <div className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3.5 text-sm text-[var(--danger)]">
        <p className="font-semibold">Expense unavailable</p>
        <p className="mt-0.5 text-xs">{loadError ?? "Expense not found."}</p>
        {expenseId ? (
          <button
            type="button"
            onClick={() => void fetchExpense(expenseId)}
            className="mt-2 min-h-[38px] rounded-xl border border-[var(--danger)]/40 px-3 text-xs font-bold"
          >
            Retry
          </button>
        ) : null}
      </div>
    );
  }

  const p = cardAmounts(expense.payload);
  const badge = statusBadge(expense.status);
  const memberNames = Array.from(
    new Set([...(bootstrap?.members.map((m) => m.name) ?? []), ...p.participants, p.paidBy].filter(Boolean)),
  );

  // Line-items sum check (both in view mode and edit mode)
  const itemsSum = p.lineItems.reduce((sum, li) => sum + li.amount, 0);
  const hasLineMismatch =
    p.lineItems.length > 0 &&
    itemsSum !== p.total &&
    itemsSum + p.tax !== p.total;

  const editItemsSum = lineItems.reduce((sum, li) => sum + (parse(li.amount) || 0), 0);
  const editTotalNum = parse(totalText) || 0;
  const editTaxNum = parse(taxText) || 0;
  const editLineMismatch =
    lineItems.length > 0 &&
    editItemsSum !== editTotalNum &&
    editItemsSum + editTaxNum !== editTotalNum;

  const editCustomSplitsSum = participants.reduce((sum, name) => {
    const match = splitDrafts.find((s) => s.name === name);
    return sum + Math.max(0, parse(match?.share ?? "") || 0);
  }, 0);

  const canConfirm = expense.status === "draft";
  const canSend = connected && expense.canSendToTracker && !canConfirm && expense.status !== "sent" && expense.status !== "discarded";
  const shares = p.splits.map(s => s.share);
  const even = shares.length > 1 && Math.max(...shares) - Math.min(...shares) <= 1;
  const everyone = even && bootstrap?.members.length === shares.length &&
    bootstrap.members.every(m => p.splits.some(s => s.name === m.name));
  const tooLong = note.length > 4000;
  const waiting = retryAt > now;
  const showNote = canConfirm || canSend || expense.status === "logged" || expense.status === "failed";
  const isSettled = isSettledStatus(expense.status);
  const splitLabel = `${everyone ? "Split equally with everyone" : "Split"} (${p.splits.length})`;
  const hasActions = canConfirm || (canSend && Boolean(note));
  const collapsedActionLabel = canConfirm
    ? connected
      ? "Log & send draft"
      : "Log here"
    : canSend && note
      ? expense.status === "logged"
        ? "Send tracker draft"
        : "Retry draft delivery"
      : null;
  const showHeaderStatusPill = !isSettled || expense.status === "discarded";
  const merchantDiffers =
    Boolean(p.merchant.name) &&
    p.merchant.name.trim().toLowerCase() !== (p.description || "").trim().toLowerCase();
  const collapsedMetaParts = [
    `Paid by ${p.paidBy || "—"}`,
    formatShortDate(p.date),
    p.splits.length > 0 ? `Split ${p.splits.length}` : null,
    merchantDiffers ? p.merchant.name : null,
  ].filter(Boolean);

  return (
    <article className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
      {!editing ? (
        <div>
          <div className="flex items-stretch">
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => {
                userToggledRef.current = true;
                setDetailsOpen((prev) => !prev);
              }}
              className="flex min-h-[58px] min-w-0 flex-1 items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition active:bg-[var(--surface-elevated)]/60"
            >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {showHeaderStatusPill ? (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${badge.className}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
                    <span>{badge.label}</span>
                  </span>
                ) : (
                  <>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${badge.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="sr-only">{badge.label}</span>
                  </>
                )}
                <h3
                  className={`min-w-0 text-[15px] font-bold leading-snug text-[var(--ink)] ${
                    detailsOpen ? "break-words" : "truncate"
                  }`}
                >
                  {p.description || "Expense draft"}
                </h3>
                {p.fx?.isFallback ? (
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--amber-ink)]">
                    Est. FX
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-xs tabular-nums text-[var(--ink-muted)]">
                {collapsedMetaParts.join(" · ")}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="text-right">
                <p className="text-[16px] font-extrabold leading-tight tracking-tight tabular-nums text-[var(--ink)]">
                  {format(p.total)}
                </p>
                <p className="mt-0.5 text-[11px] font-semibold leading-tight tabular-nums text-[var(--ink-muted)]">
                  {p.totalUsd === null ? "USD" : formatUsd(p.totalUsd)}
                </p>
              </div>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                  detailsOpen ? "rotate-180" : ""
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </button>
        </div>
          {!detailsOpen && collapsedActionLabel ? (
            <div className="px-3.5 pb-2.5">
              <button
                type="button"
                disabled={
                  canConfirm
                    ? !bootstrap || !validBill || (connected && tooLong) || confirming || discarding
                    : confirming || waiting || tooLong
                }
                onClick={() => void handleConfirm(!canConfirm)}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[var(--ink)] px-3 text-xs font-bold text-[var(--bg)] active:scale-[0.98] disabled:opacity-50"
              >
                {confirming ? (canConfirm ? "Confirming…" : "Sending…") : collapsedActionLabel}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex items-start justify-between gap-2 px-3.5 pt-3 pb-1">
          <div className="min-w-0 flex-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
              <span>Editing draft</span>
            </span>
            <h3 className="mt-1.5 break-words text-base font-bold leading-snug text-[var(--ink)]">
              {p.description || "Expense draft"}
            </h3>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-lg font-extrabold tracking-tight tabular-nums text-[var(--ink)]">
              {format(p.total)}
            </p>
            <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
              {p.totalUsd === null ? "USD" : formatUsd(p.totalUsd)}
            </p>
          </div>
        </div>
      )}

      {!editing ? (
        <div className="collapse-panel" data-open={detailsOpen ? "true" : "false"}>
          <div aria-hidden={!detailsOpen} inert={!detailsOpen || undefined}>
            <div className="border-t border-[var(--border)] px-3.5 pt-3 pb-3.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-[var(--ink-muted)]">
                {!showHeaderStatusPill ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${badge.className}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
                    <span>{badge.label}</span>
                  </span>
                ) : null}
                <span>{p.date || "No date"}</span>
                {p.fx && <span>
                  · {p.fx.isFallback ? "Est. " : ""}
                  {p.fx.rate > 0 ? `$1 = ¥${(1 / p.fx.rate).toFixed(2)}` : "FX unavailable"}
                </span>}
              </div>

              {p.merchant.name || p.merchant.originalName ? (
                <p className="mt-1.5 break-words text-xs text-[var(--ink-muted)]">
                  <span className="font-semibold text-[var(--ink-secondary)]">
                    {p.merchant.name || p.merchant.originalName}
                  </span>
                  {p.merchant.originalName && p.merchant.name && p.merchant.originalName !== p.merchant.name
                    ? ` (${p.merchant.originalName})`
                    : ""}
                </p>
              ) : null}

              {expense.status === "failed" && expense.error ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-3 py-2 text-xs font-medium text-[var(--danger)]"
                >
                  {expense.error}
                </div>
              ) : null}

              {actionError ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-3 py-2 text-xs font-medium text-[var(--danger)]"
                >
                  {actionError}
                </div>
              ) : null}

              {hasLineMismatch ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-xs font-medium text-[var(--amber-ink)]"
                >
                  Line items add up to {format(itemsSum)}
                  {p.tax > 0 ? ` (+ ${format(p.tax)} tax)` : ""}, which does not match the {format(p.total)} total. Check before confirming.
                </div>
              ) : null}

              {p.splits.length > 0 ? (
                <div className="mt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    {splitLabel}
                  </p>
                  <ul className="mt-1.5 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                    {p.splits.map((s) => (
                      <li
                        key={s.name}
                        className="flex items-center justify-between px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-[var(--ink)]">{s.name}</span>
                        <span className="tabular-nums text-[var(--ink)]">
                          <span className="font-bold">{format(s.share)}</span>
                          <span className="ml-1.5 text-xs text-[var(--ink-muted)]">
                            {s.usd !== null && formatUsd(s.usd)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {p.lineItems.length > 0 ? (
                <div className="mt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    Line items
                  </p>
                  <ul className="mt-1.5 space-y-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs">
                    {p.lineItems.map((li, idx) => (
                      <li key={idx} className="flex items-start justify-between gap-2">
                        <span className="min-w-0 flex-1 break-words text-[var(--ink)]">
                          {li.quantity > 1 ? `${li.quantity}× ` : ""}
                          {li.translated || li.original}
                          {li.original && li.translated && li.original !== li.translated ? (
                            <span className="ml-1 text-[var(--ink-muted)]">({li.original})</span>
                          ) : null}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">
                          {format(li.amount)}
                        </span>
                      </li>
                    ))}
                    {p.tax > 0 ? (
                      <li className="flex items-center justify-between border-t border-[var(--border)] pt-1 text-[var(--ink-muted)]">
                        <span>Tax</span>
                        <span className="tabular-nums">{format(p.tax)}</span>
                      </li>
                    ) : null}
                  </ul>
                </div>
              ) : null}

              {canConfirm && p.notes ? (
                <p className="mt-2.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--ink-muted)]">
                  {p.notes}
                </p>
              ) : null}

              {!trackerEnabled && canConfirm ? (
                <p className="mt-3 text-sm text-[var(--ink-secondary)]">
                  {validBill ? "This expense will be logged in Nippon HQ only." : "Edit this draft to set a valid date and positive total."}
                </p>
              ) : trackerEnabled && showNote && note ? (
                <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--ink-muted)]">Tracker note</p>
                    <button
                      type="button"
                      onClick={() => void handleCopyNote()}
                      className="inline-flex min-h-[36px] items-center text-xs font-semibold text-[var(--osaka)]"
                    >
                      {copied ? "Copied" : "Copy note"}
                    </button>
                  </div>
                  <p className="select-text break-words text-sm text-[var(--ink)]">{note}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {connected && (canConfirm || canSend)
                      ? TRACKER_CONFIRM_DISCLOSURE
                      : !connected
                        ? "Connect in Expenses to send drafts, or paste this note into the tracker yourself."
                        : "Check the tracker before pasting this note to avoid a duplicate."}
                  </p>
                </div>
              ) : trackerEnabled && showNote ? (
                <p role="alert" className="mt-3 text-sm text-[var(--danger)]">
                  {canConfirm ? "Edit this draft to set a valid date and a positive yen total." : "This expense needs a valid date and total to create a tracker note."}
                </p>
              ) : null}

              {showNote && tooLong && connected ? (
                <p role="alert" className="mt-2 text-xs text-[var(--danger)]">
                  Shorten the tracker note to 4,000 characters or fewer.
                </p>
              ) : null}

              {expense.status === "sent" ? (
                showSentHint ? (
                  <p className="mt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
                    Draft sent. In Payments → Paste from notes, choose who paid and check the split.
                    {trackerUrl ? (
                      <a
                        className="ml-1.5 inline-flex min-h-[36px] items-center font-semibold text-[var(--osaka)]"
                        href={trackerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open payment tracker ↗
                      </a>
                    ) : null}
                  </p>
                ) : trackerUrl ? (
                  <div className="mt-2.5 flex justify-end">
                    <a
                      className="inline-flex min-h-[36px] items-center text-xs font-semibold text-[var(--osaka)]"
                      href={trackerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open payment tracker ↗
                    </a>
                  </div>
                ) : null
              ) : null}

              {canSend && waiting ? (
                <p role="status" className="mt-2 text-xs text-[var(--ink-muted)]">
                  Try again after {new Date(retryAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" })}.
                </p>
              ) : null}

              {hasActions ? (
                <div className="mt-3.5 flex flex-wrap gap-2">
                  {canConfirm ? (
                    <button
                      type="button"
                      disabled={!bootstrap || !validBill || (connected && tooLong) || confirming || discarding}
                      onClick={() => void handleConfirm()}
                      className="min-h-[44px] flex-[1_1_148px] whitespace-nowrap rounded-xl bg-[var(--tokyo)] px-3.5 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
                    >
                      {confirming ? "Confirming…" : connected ? "Log & send draft" : "Log here"}
                    </button>
                  ) : null}

                  {canSend && note ? (
                    <button
                      type="button"
                      disabled={confirming || waiting || tooLong}
                      onClick={() => void handleConfirm(true)}
                      className="min-h-11 flex-[1_1_148px] whitespace-nowrap rounded-xl bg-[var(--ink)] px-3.5 text-sm font-bold text-[var(--bg)] active:scale-[0.98] disabled:opacity-50"
                    >
                      {confirming ? "Sending…" : expense.status === "logged" ? "Send tracker draft" : "Retry draft delivery"}
                    </button>
                  ) : null}

                  {canConfirm ? (
                    <button
                      type="button"
                      disabled={confirming || discarding}
                      onClick={startEditing}
                      className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] active:scale-[0.98]"
                    >
                      Edit
                    </button>
                  ) : null}

                  {canConfirm ? (
                    <button
                      type="button"
                      disabled={confirming || discarding}
                      onClick={() => void handleDiscard()}
                      className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--danger)] active:scale-[0.98]"
                    >
                      {discarding ? "..." : "Discard"}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-3 border-t border-[var(--border)] px-3.5 pt-3 pb-3.5">
          {actionError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-3 py-2 text-xs font-medium text-[var(--danger)]"
            >
              {actionError}
            </div>
          ) : null}
          {editLineMismatch ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-xs font-medium text-[var(--amber-ink)]"
            >
              Line items sum to {format(editItemsSum)}
              {editTaxNum > 0 ? ` (+ ${format(editTaxNum)} tax)` : ""}, vs total {format(editTotalNum)}.
            </div>
          ) : null}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Total ({currency})
              </label>
              <input
                type="text"
                inputMode={usd ? "decimal" : "numeric"}
                aria-label={`Total in ${currency}`}
                value={totalText}
                onChange={(e) => setTotalText(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base tabular-nums text-[var(--ink)] disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Tax ({currency})
              </label>
              <input
                type="text"
                inputMode={usd ? "decimal" : "numeric"}
                aria-label={`Tax in ${currency}`}
                value={taxText}
                onChange={(e) => setTaxText(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base tabular-nums text-[var(--ink)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Merchant
              </label>
              <input
                type="text"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                placeholder="Shop name"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Paid by
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {memberNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={paidBy === name}
                  onClick={() => setPaidBy(name)}
                  className={`min-h-[38px] rounded-full border px-3 text-xs font-bold ${
                    paidBy === name
                      ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Split between
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {Array.from(new Set([...memberNames, ...participants])).map((name) => {
                const included = participants.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={included}
                    onClick={() => {
                      const next = included
                        ? participants.filter((n) => n !== name)
                        : [...participants, name];
                      setParticipants(next);
                      if (!included && !splitDrafts.some((s) => s.name === name)) {
                        setSplitDrafts((prev) => [...prev, { name, share: "0" }]);
                      }
                    }}
                    className={`min-h-[38px] rounded-full border px-3 text-xs font-bold ${
                      included
                        ? "border-transparent bg-[var(--tokyo)] text-white"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)]"
                    }`}
                  >
                    {included ? "✓ " : "+ "}
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={customParticipant}
                onChange={(e) => setCustomParticipant(e.target.value)}
                placeholder="Add person to split"
                className="min-h-[42px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = customParticipant.trim();
                  if (!trimmed) return;
                  if (!participants.includes(trimmed)) {
                    setParticipants((prev) => [...prev, trimmed]);
                    setSplitDrafts((prev) => [...prev, { name: trimmed, share: "0" }]);
                  }
                  setCustomParticipant("");
                }}
                className="min-h-[44px] min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)]"
              >
                Add
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--ink)]">Custom per-person splits</span>
              <button
                type="button"
                onClick={() => {
                  if (!customSplitsMode) {
                    const equal = participants.length
                      ? Math.floor(editTotalNum / participants.length)
                      : 0;
                    const rem = participants.length
                      ? editTotalNum - equal * participants.length
                      : 0;
                    setSplitDrafts(
                      participants.map((name, i) => ({
                        name,
                        share: amountText(equal + (i < rem ? 1 : 0)),
                      })),
                    );
                  }
                  setCustomSplitsMode((v) => !v);
                }}
                className="min-h-[44px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                {customSplitsMode ? "Use equal split" : "Edit splits"}
              </button>
            </div>
            {customSplitsMode ? (
              <div className="mt-2.5 space-y-2">
                {participants.map((name) => {
                  const val = splitDrafts.find((s) => s.name === name)?.share ?? "0";
                  return (
                    <div key={name} className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[var(--ink)]">{name}</span>
                      <input
                        type="text"
                        inputMode={usd ? "decimal" : "numeric"}
                        aria-label={`Share for ${name} in ${currency}`}
                        value={val}
                        onChange={(e) => {
                          const v = e.target.value;
                          setSplitDrafts((prev) =>
                            prev.some((s) => s.name === name)
                              ? prev.map((s) => (s.name === name ? { ...s, share: v } : s))
                              : [...prev, { name, share: v }],
                          );
                        }}
                        className="min-h-[44px] w-32 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-right text-base tabular-nums text-[var(--ink)]"
                      />
                    </div>
                  );
                })}
                <p className="text-right text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
                  Custom split total: {format(editCustomSplitsSum)}
                </p>
              </div>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Line items
              </label>
              <button
                type="button"
                onClick={() =>
                  setLineItems((prev) => [
                    ...prev,
                    { original: "", translated: "", quantity: "1", amount: "0" },
                  ])
                }
                className="min-h-[44px] rounded-lg px-2 text-xs font-bold text-[var(--osaka)]"
              >
                + Add item
              </button>
            </div>
            {lineItems.length > 0 ? (
              <div className="mt-1.5 space-y-2">
                {lineItems.map((li, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_88px_36px] items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={li.translated || li.original}
                      onChange={(e) =>
                        setLineItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, translated: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="Item name"
                      className="min-h-[44px] min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 text-base text-[var(--ink)]"
                    />
                    <input
                      type="text"
                      inputMode={usd ? "decimal" : "numeric"}
                      aria-label={`Item ${idx + 1} in ${currency}`}
                      value={li.amount}
                      onChange={(e) =>
                        setLineItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, amount: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder={usd ? "$" : "¥"}
                      className="min-h-[44px] min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-right text-base tabular-nums text-[var(--ink)]"
                    />
                    <button
                      type="button"
                      aria-label="Remove line item"
                      onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex h-10 w-9 items-center justify-center rounded-lg text-[var(--danger)]"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--ink)]"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setActionError(null);
              }}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveEdit()}
              className="min-h-[44px] flex-1 rounded-xl bg-[var(--ink)] text-sm font-bold text-[var(--bg)] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save draft"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
