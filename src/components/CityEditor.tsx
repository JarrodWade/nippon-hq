"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, GeocodeResult } from "@/lib/contract";
import { monthHintDate } from "@/lib/date-range";
import { apiJson } from "./api";
import { countSpanDays, getCityTheme } from "./city-theme";
import { DateRangeField } from "./DateRangeField";
import { FormActions, FormGroup, FormInput, FormRow, FormStack, FormTextarea, iosField } from "./FormBits";
import { CityLineMark, ModalSheet } from "./StationBadge";
import { TrainIcon } from "./TripIcons";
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
  const [timeZone, setTimeZone] = useState("");
  const [countryCode, setCountryCode] = useState<string | null>(null);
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
  const endChosen = useRef(false);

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
    endChosen.current = Boolean(city?.endDate);
    if (city) {
      setName(city.name);
      setRegion(city.region);
      setLatitude(city.latitude);
      setLongitude(city.longitude);
      setTimeZone(city.timeZone);
      setCountryCode(city.countryCode ?? null);
      setStartDate(city.startDate ?? "");
      setEndDate(city.endDate ?? "");
      setDayCount(city.dayCount ? String(city.dayCount) : "");
      setNotes(city.notes);
    } else {
      setName("");
      setRegion("");
      setLatitude(null);
      setLongitude(null);
      setTimeZone("");
      setCountryCode(null);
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
    let active = true;
    geocodeTimer.current = setTimeout(() => {
      void apiJson<{ results: GeocodeResult[] }>(`/api/geocode?q=${encodeURIComponent(q)}&country=${bootstrap?.trip.destinationCountry ?? "JP"}`)
        .then((data) => active && setSuggestions(data.results.slice(0, 6)))
        .catch(() => active && setSuggestions([]));
    }, 280);
    return () => {
      active = false;
      if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    };
  }, [name, nameEdited, state.open, bootstrap?.trip.destinationCountry]);

  if (!state.open) return null;

  const pickSuggestion = (hit: GeocodeResult) => {
    setName(hit.name);
    setNameEdited(false);
    setRegion(hit.region);
    setLatitude(hit.latitude);
    setLongitude(hit.longitude);
    setTimeZone(hit.timeZone);
    setCountryCode(hit.countryCode ?? null);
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
    const chosenEnd = endChosen.current ? endDate : "";
    if (chosenEnd && !startDate) {
      setErr("Set a start date too.");
      return;
    }
    if (startDate && chosenEnd) {
      const span = countSpanDays(startDate, chosenEnd);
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
        timeZone, countryCode,
        notes: notes.trim(),
        startDate: startDate || null,
      };
      if (startDate && chosenEnd) body.endDate = chosenEnd;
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


  return (
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit city" : "Add a city"}
      icon={name.trim() ? <CityLineMark name={name} size={28} /> : <TrainIcon className="h-5 w-5" />}
      dismissible={!saving && !deleting}
      onClose={() => {
        const changed = name !== (city?.name ?? "") || notes !== (city?.notes ?? "") ||
          startDate !== (city?.startDate ?? "") || endDate !== (city?.endDate ?? "") ||
          dayCount !== (city?.dayCount ? String(city.dayCount) : "") ||
          latitude !== (city?.latitude ?? null) || longitude !== (city?.longitude ?? null) ||
          timeZone !== (city?.timeZone ?? "") || region !== (city?.region ?? "");
        if (!changed || window.confirm("Discard unsaved city changes?")) onClose();
      }}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}

        <FormGroup
          title="City"
          icon={<TrainIcon className="h-3.5 w-3.5" />}
          mark={name.trim() ? <CityLineMark name={name} /> : undefined}
        >
          <FormRow label="Name" htmlFor="city-name">
            <FormInput
              id="city-name"
              {...iosField.words}
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameEdited(true);
                setCountryCode(null); setTimeZone(""); setLatitude(null); setLongitude(null); setRegion("");
              }}
            />
          </FormRow>
          <p className="px-3.5 py-2 text-xs text-[var(--ink-muted)]">{timeZone ? [region, timeZone].filter(Boolean).join(" · ") : "Select a city result for local times and weather. Without a match, check times on your device."}</p>
          {suggestions.length > 0 ? (
            <ul className="bg-[var(--bg)]">
              {suggestions.map((hit) => (
                <li key={`${hit.name}-${hit.latitude}-${hit.longitude}`}>
                  <button
                    type="button"
                    onClick={() => pickSuggestion(hit)}
                    className="flex min-h-[44px] w-full flex-col items-start justify-center px-3.5 py-2 text-left"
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
        </FormGroup>

        <FormGroup title="Dates" icon={<TrainIcon className="h-3.5 w-3.5" />}>
          <DateRangeField
            id="city-dates"
            label="Dates"
            start={startDate}
            end={endDate}
            hintDate={
              (bootstrap?.cities ?? [])
                .map((row) => row.startDate)
                .filter((value): value is string => Boolean(value))
                .sort()[0] ?? bootstrap?.trip.startDate ?? monthHintDate(bootstrap?.trip.month)
            }
            otherRanges={(bootstrap?.cities ?? [])
              .filter((row) => row.id !== city?.id && Boolean(row.startDate))
              .map((row) => ({
                id: row.id,
                label: row.name,
                start: row.startDate!,
                end: row.endDate ?? row.startDate!,
                colorVar: getCityTheme(row.name).cssVar,
              }))}
            onChange={({ start, end }) => {
              setStartDate(start);
              setEndDate(end);
              endChosen.current = Boolean(end);
              if (start && end) {
                const span = countSpanDays(start, end);
                if (span && span > 0) setDayCount(String(span));
              }
            }}
          />
          <FormRow label="Days" htmlFor="city-days">
            <FormInput
              id="city-days"
              {...iosField.numeric}
              value={dayCount}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 2);
                endChosen.current = false;
                setEndDate("");
                setDayCount(digits);
              }}
            />
          </FormRow>
          <FormStack label="Notes" htmlFor="city-notes">
            <FormTextarea id="city-notes" {...iosField.sentences} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormStack>
        </FormGroup>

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
              Remove {city.name}? Bookings and activities stay on the trip.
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

        <FormActions
          saving={saving}
          deleting={deleting}
          saveLabel={state.mode === "edit" ? "Save" : "Add city"}
          onDelete={state.mode === "edit" && !confirmDelete ? () => setConfirmDelete(true) : undefined}
        />
      </form>
    </ModalSheet>
  );
}
