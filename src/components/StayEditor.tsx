"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Stay } from "@/lib/contract";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { apiJson } from "./api";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

export type StayEditorState =
  | { open: false }
  | { open: true; mode: "create"; city: City }
  | { open: true; mode: "edit"; city: City; stay: Stay };

export function StayEditor({ state, onClose }: { state: StayEditorState; onClose: () => void }) {
  const { requireMember, upsertStayLocal, removeStayLocal, toastUndo, refresh } = useTrip();
  const stay = state.open && state.mode === "edit" ? state.stay : null;
  const city = state.open ? state.city : null;
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [url, setUrl] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [confirmationUrl, setConfirmationUrl] = useState("");
  const [confirmationImageId, setConfirmationImageId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seededRef = useRef(false);

  useEffect(() => {
    if (!state.open) {
      seededRef.current = false;
      return;
    }
    if (seededRef.current) return;
    seededRef.current = true;
    setSaving(false);
    setDeleting(false);
    setNameEdited(false);
    if (stay) {
      setName(stay.name);
      setCheckIn(stay.checkIn ?? "");
      setCheckOut(stay.checkOut ?? "");
      setUrl(stay.url ?? "");
      setMapUrl(stay.mapUrl ?? "");
      setConfirmationUrl(stay.confirmationUrl ?? "");
      setConfirmationImageId(stay.confirmationImageId);
      setNotes(stay.notes);
    } else {
      setName("");
      setCheckIn(city?.startDate ?? "");
      setCheckOut(city?.endDate ?? "");
      setUrl("");
      setMapUrl("");
      setConfirmationUrl("");
      setConfirmationImageId(null);
      setNotes("");
    }
    setErr(null);
  }, [state.open, stay, city]);

  if (!state.open) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErr("Name is required.");
      return;
    }
    let safeUrl: string | null = null;
    if (url.trim()) {
      safeUrl = safeHttpUrl(url.trim());
      if (!safeUrl) {
        setErr("Link must start with http:// or https://");
        return;
      }
    }
    const filledMap = mapUrl.trim() || googleMapsSearchUrl(trimmed, state.city.name);
    const safeMap = safeHttpUrl(filledMap);
    if (!safeMap) {
      setErr("Map link must start with http:// or https://");
      return;
    }
    if (confirmationUrl.trim() && !safeHttpUrl(confirmationUrl.trim())) {
      setErr("Confirmation link must start with http:// or https://");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const body = {
        cityId: state.city.id,
        name: trimmed,
        checkIn: checkIn || null,
        checkOut: checkOut || null,
        url: safeUrl,
        mapUrl: safeMap,
        confirmationUrl: confirmationUrl.trim() ? safeHttpUrl(confirmationUrl.trim()) : null,
        confirmationImageId,
        notes: notes.trim(),
      };
      if (state.mode === "edit") {
        const res = await apiJson<{ stay: Stay; changeId: number | null }>(
          `/api/stays/${encodeURIComponent(state.stay.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertStayLocal(res.stay);
        toastUndo("Hotel updated", res.changeId);
      } else {
        const res = await apiJson<{ stay: Stay; changeId: number | null }>("/api/stays", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertStayLocal(res.stay);
        toastUndo(`Added ${res.stay.name}`, res.changeId);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save hotel.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (state.mode !== "edit" || deleting) return;
    setDeleting(true);
    try {
      const res = await apiJson<{ ok: boolean; changeId: number | null }>(
        `/api/stays/${encodeURIComponent(state.stay.id)}`,
        { method: "DELETE" },
      );
      removeStayLocal(state.stay.id);
      onClose();
      toastUndo(`Removed ${state.stay.name}`, res.changeId);
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove hotel.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalSheet open={state.open} title={state.mode === "edit" ? "Edit hotel" : "Add a hotel"} onClose={onClose}>
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
        <div>
          <label htmlFor="stay-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Name
          </label>
          <input
            id="stay-name"
            type="text"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameEdited(true);
            }}
            autoComplete="off"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
          <PlaceSuggest
            query={nameEdited ? name : ""}
            city={state.city.name}
            onPick={(hit) => {
              setName(hit.name);
              setMapUrl(hit.mapsUrl);
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="stay-in" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Check-in
            </label>
            <input
              id="stay-in"
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="stay-out" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Check-out
            </label>
            <input
              id="stay-out"
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]"
            />
          </div>
        </div>
        <div>
          <label htmlFor="stay-url" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Link
          </label>
          <input
            id="stay-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="stay-confirm" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Confirmation link
          </label>
          <input
            id="stay-confirm"
            type="url"
            value={confirmationUrl}
            onChange={(e) => setConfirmationUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="stay-confirm-photo" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Confirmation photo
          </label>
          <label className="mt-1.5 flex min-h-[46px] cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)]">
            {confirmationImageId ? "Replace confirmation photo" : "Add a confirmation photo"}
            <input
              id="stay-confirm-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const form = new FormData();
                form.set("image", file, file.name);
                void apiJson<{ id: string }>("/api/images", { method: "POST", body: form })
                  .then((res) => setConfirmationImageId(res.id))
                  .catch((error: unknown) => setErr(error instanceof Error ? error.message : "Could not save photo."));
              }}
            />
          </label>
          {confirmationImageId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/images/${encodeURIComponent(confirmationImageId)}`} alt="" className="mt-2 max-h-32 max-w-full rounded-xl object-contain" />
          ) : null}
        </div>
        <div>
          <label htmlFor="stay-map" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Map link
          </label>
          <input
            id="stay-map"
            type="url"
            value={mapUrl}
            onChange={(e) => setMapUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="stay-notes" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Notes
          </label>
          <textarea
            id="stay-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)]"
          />
        </div>
        <div className="flex gap-2.5 pt-1">
          {state.mode === "edit" ? (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => void handleDelete()}
              className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 text-sm font-semibold text-[var(--danger)] disabled:opacity-50"
            >
              {deleting ? "..." : "Delete"}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving || deleting}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
