"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Flight } from "@/lib/contract";
import { apiJson } from "./api";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

export type FlightEditorState = { open: false } | { open: true; flight?: Flight };

export function FlightEditor({ state, onClose }: { state: FlightEditorState; onClose: () => void }) {
  const { requireMember, toastUndo, refresh } = useTrip();
  const flight = state.open ? state.flight : undefined;
  const [airline, setAirline] = useState("");
  const [flightNumber, setFlightNumber] = useState("");
  const [fromPlace, setFromPlace] = useState("");
  const [toPlace, setToPlace] = useState("");
  const [departAt, setDepartAt] = useState("");
  const [arriveAt, setArriveAt] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [confirmationUrl, setConfirmationUrl] = useState("");
  const [travelers, setTravelers] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!state.open) return;
    setAirline(flight?.airline ?? "");
    setFlightNumber(flight?.flightNumber ?? "");
    setFromPlace(flight?.fromPlace ?? "");
    setToPlace(flight?.toPlace ?? "");
    setDepartAt(flight?.departAt ?? "");
    setArriveAt(flight?.arriveAt ?? "");
    setConfirmation(flight?.confirmation ?? "");
    setConfirmationUrl(flight?.confirmationUrl ?? "");
    setTravelers(flight?.travelers ?? "");
    setNotes(flight?.notes ?? "");
    setErr(null);
  }, [state.open, flight]);

  if (!state.open) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    if (!fromPlace.trim() || !toPlace.trim()) {
      setErr("From and to are required.");
      return;
    }
    let safeUrl: string | null = null;
    if (confirmationUrl.trim()) {
      safeUrl = safeHttpUrl(confirmationUrl.trim());
      if (!safeUrl) {
        setErr("Confirmation link must start with http:// or https://");
        return;
      }
    }
    setSaving(true);
    setErr(null);
    try {
      const body = {
        airline: airline.trim(),
        flightNumber: flightNumber.trim(),
        fromPlace: fromPlace.trim(),
        toPlace: toPlace.trim(),
        departAt: departAt.trim() || null,
        arriveAt: arriveAt.trim() || null,
        confirmation: confirmation.trim(),
        confirmationUrl: safeUrl,
        travelers: travelers.trim(),
        notes: notes.trim(),
      };
      if (flight) {
        const res = await apiJson<{ changeId: number | null }>(`/api/flights/${encodeURIComponent(flight.id)}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toastUndo("Flight updated", res.changeId);
      } else {
        const res = await apiJson<{ changeId: number | null }>("/api/flights", {
          method: "POST",
          body: JSON.stringify(body),
        });
        toastUndo("Flight added", res.changeId);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save flight.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!flight || !requireMember()) return;
    setSaving(true);
    try {
      const res = await apiJson<{ changeId: number | null }>(`/api/flights/${encodeURIComponent(flight.id)}`, {
        method: "DELETE",
      });
      toastUndo("Flight removed", res.changeId);
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove flight.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet open title={flight ? "Edit flight" : "Add flight"} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <input value={airline} onChange={(e) => setAirline(e.target.value)} placeholder="Airline" className="min-h-[46px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
          <input value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} placeholder="Flight" className="min-h-[46px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} placeholder="From" className="min-h-[46px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
          <input value={toPlace} onChange={(e) => setToPlace(e.target.value)} placeholder="To" className="min-h-[46px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        </div>
        <input value={departAt} onChange={(e) => setDepartAt(e.target.value)} placeholder="Departs" className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        <input value={arriveAt} onChange={(e) => setArriveAt(e.target.value)} placeholder="Arrives" className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        <input value={travelers} onChange={(e) => setTravelers(e.target.value)} placeholder="Who is on this flight" className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} placeholder="Confirmation" className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        <input value={confirmationUrl} onChange={(e) => setConfirmationUrl(e.target.value)} placeholder="Confirmation link" className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base" />
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" rows={3} className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base" />
        {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
        <div className="flex gap-2">
          {flight ? (
            <button type="button" onClick={() => void remove()} className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 text-sm font-semibold">
              Remove
            </button>
          ) : null}
          <button type="submit" disabled={saving} className="min-h-[44px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
