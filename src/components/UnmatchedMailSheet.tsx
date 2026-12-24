"use client";

import { useEffect, useState } from "react";
import type { UnmatchedMail } from "@/lib/contract";
import { apiJson } from "./api";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

type TripChoice = { id: string; name: string };

export function UnmatchedMailSheet({
  open,
  mail,
  currentTripId,
  onClose,
  onAssigned,
}: {
  open: boolean;
  mail: UnmatchedMail[];
  currentTripId: string;
  onClose: () => void;
  onAssigned: () => void;
}) {
  const { requireMember, refresh } = useTrip();
  const [trips, setTrips] = useState<TripChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const current = mail[0];

  useEffect(() => {
    if (!open) return;
    void apiJson<{ trips: TripChoice[] }>("/api/trips")
      .then((data) => setTrips(data.trips))
      .catch(() => setTrips([]));
  }, [open]);

  if (!open || !current) return null;

  const assign = async (tripId: string) => {
    if (!requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      await apiJson("/api/inbound", {
        method: "POST",
        body: JSON.stringify({ assignId: current.id, tripId }),
      });
      await refresh();
      onAssigned();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not put that email on a trip.");
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      await apiJson("/api/inbound", {
        method: "POST",
        body: JSON.stringify({ discardId: current.id }),
      });
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove that email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open
      title="Which trip is this email for?"
      subtitle="A forwarded booking is waiting. Pick the trip, then review it before anything is added."
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-sm font-semibold text-[var(--ink)]">{current.subject}</p>
          {current.fromEmail ? <p className="mt-1 text-xs text-[var(--ink-muted)]">From {current.fromEmail}</p> : null}
        </div>
        {trips.map((trip) => (
          <button
            key={trip.id}
            type="button"
            disabled={busy}
            onClick={() => void assign(trip.id)}
            className={`min-h-[48px] w-full rounded-xl border px-3 text-left text-sm font-bold disabled:opacity-50 ${
              trip.id === currentTripId
                ? "border-[var(--tokyo)] bg-[var(--tokyo)] text-white"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
            }`}
          >
            {trip.name}
            {trip.id === currentTripId ? " · this trip" : ""}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void discard()}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--danger)] disabled:opacity-50"
        >
          Delete this email
        </button>
        {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
      </div>
    </ModalSheet>
  );
}
