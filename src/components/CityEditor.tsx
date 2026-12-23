"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, GeocodeResult } from "@/lib/contract";
import { apiJson } from "./api";
import { countSpanDays } from "./city-theme";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

export type CityEditorState =
  | { open: false }
  | { open: true; mode: "create" }
  | { open: true; mode: "edit"; city: City };

export function CityEditor({
  state,
  onClose,
  onSaved,
}: {
  state: CityEditorState;
  onClose: () => void;
  onSaved?: (city: City) => void;
}) {
  const { bootstrap, requireMember, upsertCityLocal, removeCityLocal, toastUndo, showToast, refresh } = useTrip();
  const city = state.open && state.mode === "edit" ? state.city : null;
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [region, setRegion] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [timeZone, setTimeZone] = useState("Asia/Tokyo");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dayCount, setDayCount] = useState("");
  const [notes, setNotes] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seededRef = useRef(false);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    if (city) {
      setName(city.name);
      setRegion(city.region);
      setLatitude(city.latitude);
      setLongitude(city.longitude);
      setTimeZone(city.timeZone || "Asia/Tokyo");
      setStartDate(city.startDate ?? "");
      setEndDate(city.endDate ?? "");
      setDayCount(city.dayCount ? String(city.dayCount) : "");
      setNotes(city.notes);
    } else {
      setName("");
      setRegion("");
      setLatitude(null);
      setLongitude(null);
      setTimeZone("Asia/Tokyo");
      setStartDate("");
      setEndDate("");
      setDayCount("");
      setNotes("");
    }
    setSuggestions([]);
    setConfirmDelete(false);
    setErr(null);
  }, [state.open, city]);

  useEffect(() => {
    if (!state.open) return;
    const q = name.trim();
    if (!nameEdited || q.length < 2) {
      setSuggestions([]);
      return;
    }
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeTimer.current = setTimeout(() => {
      void apiJson<{ results: GeocodeResult[] }>(`/api/geocode?q=${encodeURIComponent(q)}`)
        .then((data) => setSuggestions(data.results.slice(0, 6)))
        .catch(() => setSuggestions([]));
    }, 280);
    return () => {
      if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    };
  }, [name, nameEdited, state.open]);

  if (!state.open) return null;

  const pickSuggestion = (hit: GeocodeResult) => {
    setName(hit.name);
    setNameEdited(false);
    setRegion(hit.region);
    setLatitude(hit.latitude);
    setLongitude(hit.longitude);
    setTimeZone(hit.timeZone || "Asia/Tokyo");
    setSuggestions([]);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErr("Name is required.");
      return;
    }
    if (endDate && !startDate) {
      setErr("Set a start date too.");
      return;
    }
    if (startDate && endDate) {
      const span = countSpanDays(startDate, endDate);
      if (span === null || span < 1) {
        setErr("The end date is before the start date.");
        return;
      }
    }

    const parsedDays = dayCount.trim() ? Math.trunc(Number(dayCount)) : undefined;
    if (parsedDays !== undefined && (!Number.isFinite(parsedDays) || parsedDays < 0)) {
      setErr("Days must be 0 or more.");
      return;
    }

    setSaving(true);
    setErr(null);
    try {
      const body: Record<string, unknown> = {
        name: trimmed,
        region: region.trim(),
        latitude,
        longitude,
        timeZone,
        notes: notes.trim(),
        startDate: startDate || null,
      };
      if (startDate && endDate) body.endDate = endDate;
      else if (parsedDays !== undefined) body.dayCount = parsedDays;
      else if (!startDate) body.dayCount = 0;

      if (state.mode === "edit") {
        const res = await apiJson<{ city: City; changeId: number | null }>(
          `/api/cities/${encodeURIComponent(state.city.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertCityLocal(res.city);
        toastUndo("City updated", res.changeId);
        onSaved?.(res.city);
      } else {
        const res = await apiJson<{ city: City; changeId: number | null }>("/api/cities", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertCityLocal(res.city);
        toastUndo(`Added ${res.city.name}`, res.changeId);
        onSaved?.(res.city);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save city.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (state.mode !== "edit" || deleting) return;
    setDeleting(true);
    setErr(null);
    try {
      const res = await apiJson<{ ok: boolean; changeId: number | null }>(
        `/api/cities/${encodeURIComponent(state.city.id)}`,
        { method: "DELETE" },
      );
      removeCityLocal(state.city.id);
      onClose();
      toastUndo(`Removed ${state.city.name}`, res.changeId);
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove city.");
    } finally {
      setDeleting(false);
    }
  };

  const moveUndated = async (direction: -1 | 1) => {
    if (state.mode !== "edit" || state.city.startDate) return;
    if (!requireMember()) return;
    const undated = (bootstrap?.cities ?? []).filter((c) => !c.startDate);
    const index = undated.findIndex((c) => c.id === state.city.id);
    const neighbor = undated[index + direction];
    if (!neighbor) return;
    try {
      const [a, b] = await Promise.all([
        apiJson<{ city: City; changeId: number | null }>(`/api/cities/${encodeURIComponent(state.city.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: neighbor.sortOrder }),
        }),
        apiJson<{ city: City; changeId: number | null }>(`/api/cities/${encodeURIComponent(neighbor.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: state.city.sortOrder }),
        }),
      ]);
      upsertCityLocal(a.city);
      upsertCityLocal(b.city);
      toastUndo("City order updated", a.changeId);
      void refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not reorder city.", { tone: "error" });
    }
  };

  const stayCount = city ? (bootstrap?.stays.filter((s) => s.cityId === city.id).length ?? 0) : 0;
  const ideaCount = city ? (bootstrap?.ideas.filter((i) => i.cityId === city.id).length ?? 0) : 0;

  return (
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit city" : "Add a city"}
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}

        <div>
          <label htmlFor="city-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Name
          </label>
          <input
            id="city-name"
            type="text"
            required
            autoComplete="off"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameEdited(true);
            }}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
          {suggestions.length > 0 ? (
            <ul className="mt-1.5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              {suggestions.map((hit) => (
                <li key={`${hit.name}-${hit.latitude}-${hit.longitude}`}>
                  <button
                    type="button"
                    onClick={() => pickSuggestion(hit)}
                    className="flex min-h-[44px] w-full flex-col items-start justify-center px-3 py-2 text-left"
                  >
                    <span className="text-sm font-semibold text-[var(--ink)]">{hit.name}</span>
                    <span className="text-xs text-[var(--ink-muted)]">
                      {[hit.region, hit.country].filter(Boolean).join(", ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="city-start" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Start
            </label>
            <input
              id="city-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="city-end" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              End
            </label>
            <input
              id="city-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="city-days" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Days
          </label>
          <input
            id="city-days"
            type="number"
            inputMode="numeric"
            min={0}
            max={60}
            value={dayCount}
            onChange={(e) => setDayCount(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base tabular-nums text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="city-notes" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Notes
          </label>
          <textarea
            id="city-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)]"
          />
        </div>

        {state.mode === "edit" && !state.city.startDate ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void moveUndated(-1)}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold"
            >
              Move earlier
            </button>
            <button
              type="button"
              onClick={() => void moveUndated(1)}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold"
            >
              Move later
            </button>
          </div>
        ) : null}

        {confirmDelete && city ? (
          <div className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3.5">
            <p className="text-sm text-[var(--danger)]">
              Delete {city.name}? {stayCount} {stayCount === 1 ? "hotel" : "hotels"} and {ideaCount}{" "}
              {ideaCount === 1 ? "idea" : "ideas"} go with it.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm font-semibold"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-[44px] flex-1 rounded-xl bg-[var(--danger)] text-sm font-semibold text-white disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex gap-2.5 pt-1">
          {state.mode === "edit" && !confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 text-sm font-semibold text-[var(--danger)]"
            >
              Delete
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving || deleting}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : state.mode === "edit" ? "Save" : "Add city"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
