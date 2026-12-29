"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Stay } from "@/lib/contract";
import { addDays } from "@/lib/dates";
import { monthHintDate } from "@/lib/date-range";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { cityPickerLabel, getCityTheme } from "./city-theme";
import { BookingFields, SchedulePicker } from "./BookingFields";
import { useBooking } from "./booking-form";
import { apiJson } from "./api";
import { DateRangeField } from "./DateRangeField";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, iosField } from "./FormBits";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityLineMark, ModalSheet } from "./StationBadge";
import { BedIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type StayEditorState =
  | { open: false }
  | { open: true; mode: "create"; city?: City | null; night?: string }
  | { open: true; mode: "edit"; city: City | null; stay: Stay };

export function StayEditor({ state, onClose }: { state: StayEditorState; onClose: () => void }) {
  const { bootstrap, requireMember, upsertStayLocal, removeStayLocal, toastUndo, refresh } = useTrip();
  const cities = bootstrap?.cities ?? [];
  const stay = state.open && state.mode === "edit" ? state.stay : null;
  const booking = useBooking("stay", state.open, stay);
  const [cityId, setCityId] = useState("");
  const [name, setName] = useState("");
  const [markBooked, setMarkBooked] = useState(false);
  const [nameEdited, setNameEdited] = useState(false);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [checkInTime, setCheckInTime] = useState("");
  const [checkOutTime, setCheckOutTime] = useState("");
  const [mapUrl, setMapUrl] = useState("");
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
    setMarkBooked(false);
    const city = state.mode === "edit" ? state.city : state.city ?? null;
    setCityId(city?.id ?? "");
    if (stay) {
      setName(stay.name);
      setCheckIn(stay.checkIn ?? "");
      setCheckOut(stay.checkOut ?? "");
      setCheckInTime(stay.checkInTime ?? "");
      setCheckOutTime(stay.checkOutTime ?? "");
      setMapUrl(stay.mapUrl ?? "");
    } else {
      setName("");
      const night = state.mode === "create" ? state.night : null;
      setCheckIn(night ?? "");
      setCheckOut(night ? addDays(night, 1) : "");
      setCheckInTime("");
      setCheckOutTime("");
      setMapUrl("");
    }
    setErr(null);
  }, [state.open, stay, state, cities]);

  if (!state.open) return null;

  const city = cities.find((row) => row.id === cityId) ?? null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember() || saving || booking.uploading) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErr("Name is required.");
      return;
    }
    const filledMap = mapUrl.trim() || googleMapsSearchUrl(trimmed, city?.name ?? "");
    const safeMap = safeHttpUrl(filledMap);
    if (!safeMap) {
      setErr("Map link must start with http:// or https://");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const body = booking.payload({
        ...(stay?.proposedStay && markBooked && { proposedStay: false }),
        cityId: city?.id ?? null,
        name: trimmed,
        checkIn: checkIn || null,
        checkOut: checkOut || null,
        checkInTime: checkInTime || null,
        checkOutTime: checkOutTime || null,
        mapUrl: stay && mapUrl === (stay.mapUrl ?? "") ? stay.mapUrl : safeMap,
      });
      if (state.mode === "edit") {
        const res = await apiJson<{ stay: Stay; changeId: number | null }>(
          `/api/stays/${encodeURIComponent(state.stay.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertStayLocal(res.stay);
        toastUndo("Hotel updated", booking.privateEdit ? null : res.changeId);
      } else {
        const res = await apiJson<{ stay: Stay; changeId: number | null }>("/api/stays", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertStayLocal(res.stay);
        toastUndo(`Added ${res.stay.name}`, booking.privateEdit ? null : res.changeId);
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
    if (!booking.confirmDelete()) return;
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
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit hotel" : "Add a hotel"}
      icon={city ? <CityLineMark name={city.name} size={28} /> : <BedIcon className="h-5 w-5 text-[var(--ink)]" />}
      dismissible={!saving && !booking.uploading}
      onClose={() => { if (booking.allowClose()) onClose(); }}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {stay?.proposedStay && (
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-sm">
            <input type="checkbox" checked={markBooked} disabled={saving} onChange={e => setMarkBooked(e.target.checked)} />
            <span><strong className="block">Mark proposed stay as booked</strong>
              <span className="text-xs">Only after confirmation. This updates the shared schedule.</span>
            </span>
          </label>
        )}
        <SchedulePicker form={booking} />
        <FormGroup
          title="Hotel"
          icon={<BedIcon className="h-3.5 w-3.5" />}
          mark={city ? <CityLineMark name={city.name} /> : undefined}
        >
          <div>
            <FormRow label="Name" htmlFor="stay-name">
              <FormInput
                id="stay-name"
                {...iosField.words}
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameEdited(true);
                }}
              />
            </FormRow>
            <div className="px-3.5 pb-2">
              <PlaceSuggest
                query={nameEdited ? name : ""}
                city={city?.name}
                onPick={(hit) => {
                  setName(hit.name);
                  setMapUrl(hit.mapsUrl);
                  if (!cityId) setCityId(cities.find(c => hit.area.toLowerCase().includes(c.name.toLowerCase()))?.id ?? "");
                }}
              />
            </div>
          </div>
          <FormRow label="City" htmlFor="stay-city">
            <FormSelect
              id="stay-city"
              value={cityId}
              onChange={(e) => {
                const next = e.target.value;
                setCityId(next);
              }}
            >
              <option value="">Optional</option>
              {cities.map((row) => (
                <option key={row.id} value={row.id}>
                  {cityPickerLabel(row, cities)}
                </option>
              ))}
            </FormSelect>
          </FormRow>
        </FormGroup>
        <FormGroup title="Dates" icon={<BedIcon className="h-3.5 w-3.5" />}>
          <DateRangeField
            id="stay-dates"
            label="Stay"
            start={checkIn}
            end={checkOut}
            startLabel="Check-in"
            endLabel="Check-out"
            hintDate={city?.startDate ?? bootstrap?.trip.startDate ?? monthHintDate(bootstrap?.trip.month)}
            otherRanges={cities
              .filter((row) => Boolean(row.startDate))
              .map((row) => ({
                id: row.id,
                label: row.name,
                start: row.startDate!,
                end: row.endDate ?? row.startDate!,
                colorVar: getCityTheme(row.name).cssVar,
              }))}
            onChange={({ start, end }) => {
              setCheckIn(start);
              setCheckOut(end);
            }}
          />
          <FormRow label="In time" htmlFor="stay-check-in-time">
            <FormInput
              id="stay-check-in-time"
              {...iosField.time}
              value={checkInTime}
              onChange={(e) => setCheckInTime(e.target.value)}
            />
          </FormRow>
          <FormRow label="Out time" htmlFor="stay-check-out-time">
            <FormInput
              id="stay-check-out-time"
              {...iosField.time}
              value={checkOutTime}
              onChange={(e) => setCheckOutTime(e.target.value)}
            />
          </FormRow>
        </FormGroup>
        <FormGroup title="Links" icon={<BedIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Map" htmlFor="stay-map">
            <FormInput id="stay-map" {...iosField.url} value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://" />
          </FormRow>
        </FormGroup>
        <BookingFields form={booking} />
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
        <FormActions
          saving={saving || booking.uploading}
          deleting={deleting}
          onDelete={booking.canDelete && !booking.draft ? () => void handleDelete() : undefined}
        />
      </form>
    </ModalSheet>
  );
}
