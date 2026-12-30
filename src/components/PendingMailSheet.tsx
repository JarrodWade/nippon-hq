"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { UnmatchedMail } from "@/lib/contract";
import { apiJson } from "./api";
import { ModalSheet } from "./StationBadge";

export type PendingMailTripChoice = {
  id: string;
  name: string;
};

export type ApprovedMailNotice = {
  tripId: string;
  tripName: string;
  count: number;
};

export function defaultTripIdForMail(
  mail: Pick<UnmatchedMail, "suggestedTripId">,
  trips: PendingMailTripChoice[],
  options: { preferredTripId?: string | null; lastPickedTripId?: string | null } = {},
): string {
  const valid = (id: string | null | undefined) => Boolean(id && trips.some((trip) => trip.id === id));
  if (valid(mail.suggestedTripId)) return mail.suggestedTripId!;
  if (valid(options.preferredTripId)) return options.preferredTripId!;
  if (valid(options.lastPickedTripId)) return options.lastPickedTripId!;
  return trips[0]?.id ?? "";
}

export function PendingMailSheet({
  open,
  pendingMail,
  trips,
  defaultTripId = null,
  onClose,
  onChanged,
  onApproved,
}: {
  open: boolean;
  pendingMail: UnmatchedMail[];
  trips: PendingMailTripChoice[];
  defaultTripId?: string | null;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
  onApproved?: (notice: ApprovedMailNotice) => void;
}) {
  const [tripPick, setTripPick] = useState<Record<string, string>>({});
  const [lastPickedTripId, setLastPickedTripId] = useState<string | null>(defaultTripId);
  const [bulkTripId, setBulkTripId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [approvedNotice, setApprovedNotice] = useState<ApprovedMailNotice | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    const firstSuggested =
      pendingMail.find((m) => m.suggestedTripId && trips.some((t) => t.id === m.suggestedTripId))?.suggestedTripId ??
      defaultTripId ??
      lastPickedTripId ??
      trips[0]?.id ??
      "";
    setBulkTripId((cur) => (cur && trips.some((t) => t.id === cur) ? cur : firstSuggested));
  }, [open, pendingMail, trips, defaultTripId, lastPickedTripId]);

  if (!open) return null;

  const tripNameFor = (id: string) => trips.find((t) => t.id === id)?.name ?? "Trip";

  const approveOne = async (mail: UnmatchedMail) => {
    const tripId =
      tripPick[mail.id] ||
      defaultTripIdForMail(mail, trips, { preferredTripId: defaultTripId, lastPickedTripId });
    if (!tripId) {
      setErr("Join or create a trip before approving mail.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiJson<{ ok: boolean; tripId?: string; documentIds?: string[] }>("/api/inbound", {
        method: "POST",
        body: JSON.stringify({ approveId: mail.id, tripId }),
      });
      setLastPickedTripId(tripId);
      const notice: ApprovedMailNotice = {
        tripId: res.tripId ?? tripId,
        tripName: tripNameFor(res.tripId ?? tripId),
        count: res.documentIds?.length ?? 1,
      };
      setApprovedNotice((prev) =>
        prev && prev.tripId === notice.tripId
          ? { ...prev, count: prev.count + notice.count }
          : notice,
      );
      onApproved?.(notice);
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not approve that email.");
    } finally {
      setBusy(false);
    }
  };

  const approveAll = async () => {
    const tripId = bulkTripId || defaultTripId || lastPickedTripId || trips[0]?.id || "";
    if (!tripId || pendingMail.length === 0) {
      setErr("Pick a trip for those emails.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiJson<{ ok: boolean; tripId?: string; documentIds?: string[] }>("/api/inbound", {
        method: "POST",
        body: JSON.stringify({ approveIds: pendingMail.map((m) => m.id), tripId }),
      });
      setLastPickedTripId(tripId);
      const notice: ApprovedMailNotice = {
        tripId: res.tripId ?? tripId,
        tripName: tripNameFor(res.tripId ?? tripId),
        count: res.documentIds?.length ?? pendingMail.length,
      };
      setApprovedNotice(notice);
      onApproved?.(notice);
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not approve those emails.");
    } finally {
      setBusy(false);
    }
  };

  const discardOne = async (mail: UnmatchedMail) => {
    setBusy(true);
    setErr(null);
    try {
      await apiJson("/api/inbound", {
        method: "POST",
        body: JSON.stringify({ discardId: mail.id }),
      });
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not discard that email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open
      title="Forwarded emails waiting"
      subtitle="Approval keeps the email and attachments in your private Documents for this trip. Review plans before adding them."
      onClose={onClose}
    >
      <div className="space-y-3">
        {approvedNotice ? (
          <div className="rounded-xl border border-[var(--tokyo)]/35 bg-[var(--tokyo)]/10 p-3">
            <p className="text-sm font-semibold text-[var(--ink)]">
              Reading {approvedNotice.count} {approvedNotice.count === 1 ? "document" : "documents"} in the background…
            </p>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Nothing is added to the itinerary until you review and save.
            </p>
            <Link
              href={`/trips/${approvedNotice.tripId}`}
              onClick={onClose}
              className="mt-2 inline-flex min-h-[38px] items-center rounded-lg bg-[var(--tokyo)] px-3.5 text-xs font-bold text-white"
            >
              Open {approvedNotice.tripName} →
            </Link>
          </div>
        ) : null}

        {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}

        {pendingMail.length > 1 && trips.length > 0 ? (
          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
              Approve all ({pendingMail.length})
            </p>
            {trips.length > 1 ? (
              <select
                aria-label="Trip for all waiting emails"
                value={bulkTripId}
                disabled={busy}
                onChange={(e) => {
                  setBulkTripId(e.target.value);
                  setLastPickedTripId(e.target.value);
                }}
                className="apple-form-control min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-sm text-[var(--ink)]"
              >
                {trips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    {trip.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              disabled={busy || !bulkTripId}
              onClick={() => void approveAll()}
              className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? "Approving…" : `Approve all (${pendingMail.length}) for ${tripNameFor(bulkTripId)}`}
            </button>
          </div>
        ) : null}

        {pendingMail.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">All caught up • 準備万端</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">No forwarded emails waiting for approval.</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {pendingMail.map((mail) => {
              const selectedTripId =
                tripPick[mail.id] ??
                defaultTripIdForMail(mail, trips, { preferredTripId: defaultTripId, lastPickedTripId });
              const suggestedTripName = mail.suggestedTripId ? tripNameFor(mail.suggestedTripId) : null;
              return (
                <li key={mail.id} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div>
                    <p className="text-sm font-semibold text-[var(--ink)]">{mail.subject}</p>
                    <p className="text-xs text-[var(--ink-muted)]">{mail.fromEmail}</p>
                    {suggestedTripName && mail.matchReason ? (
                      <p className="mt-1 inline-flex items-center rounded-full bg-[var(--tokyo)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--tokyo)]">
                        Suggested: {suggestedTripName} · {mail.matchReason}
                      </p>
                    ) : null}
                  </div>
                  {trips.length > 1 ? (
                    <select
                      aria-label={`Trip for ${mail.subject}`}
                      value={selectedTripId}
                      disabled={busy}
                      onChange={(e) => {
                        setTripPick((current) => ({ ...current, [mail.id]: e.target.value }));
                        setLastPickedTripId(e.target.value);
                      }}
                      className="apple-form-control min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-sm text-[var(--ink)]"
                    >
                      {trips.map((trip) => (
                        <option key={trip.id} value={trip.id}>
                          {trip.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy || !selectedTripId}
                      onClick={() => void approveOne(mail)}
                      className="min-h-[42px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
                    >
                      {trips.length === 1 ? `Approve for ${tripNameFor(selectedTripId)}` : "Approve email"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void discardOne(mail)}
                      className="min-h-[42px] flex-1 rounded-xl border border-[var(--border-strong)] text-sm font-semibold text-[var(--ink-secondary)] disabled:opacity-50"
                    >
                      Discard
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ModalSheet>
  );
}
