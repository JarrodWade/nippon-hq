"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Stay, TripDocument } from "@/lib/contract";
import { monthHintDate } from "@/lib/date-range";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { cityPickerLabel, getCityTheme } from "./city-theme";
import { apiJson } from "./api";
import { DateRangeField } from "./DateRangeField";
import { DocumentAttach, firstImageId } from "./DocumentAttach";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, FormStack, FormTextarea, iosField } from "./FormBits";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityLineMark, ModalSheet } from "./StationBadge";
import { BedIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type StayEditorState =
  | { open: false }
  | { open: true; mode: "create"; city?: City | null }
  | { open: true; mode: "edit"; city: City; stay: Stay };

export function StayEditor({ state, onClose }: { state: StayEditorState; onClose: () => void }) {
  const { bootstrap, requireMember, upsertStayLocal, removeStayLocal, toastUndo, refresh } = useTrip();
  const cities = bootstrap?.cities ?? [];
  const stay = state.open && state.mode === "edit" ? state.stay : null;
  const initialCity = state.open ? (state.mode === "edit" ? state.city : state.city ?? cities[0] ?? null) : null;
  const [cityId, setCityId] = useState("");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [checkInTime, setCheckInTime] = useState("");
  const [checkOutTime, setCheckOutTime] = useState("");
  const [url, setUrl] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [confirmationUrl, setConfirmationUrl] = useState("");
  const [documents, setDocuments] = useState<TripDocument[]>([]);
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
    const city = state.mode === "edit" ? state.city : state.city ?? cities[0] ?? null;
    setCityId(city?.id ?? "");
    if (stay) {
      setName(stay.name);
      setCheckIn(stay.checkIn ?? "");
      setCheckOut(stay.checkOut ?? "");
      setCheckInTime(stay.checkInTime ?? "");
      setCheckOutTime(stay.checkOutTime ?? "");
      setUrl(stay.url ?? "");
      setMapUrl(stay.mapUrl ?? "");
      setConfirmationUrl(stay.confirmationUrl ?? "");
      setDocuments(stay.documents ?? []);
      setNotes(stay.notes);
    } else {
      setName("");
      setCheckIn(city?.startDate ?? "");
      setCheckOut(city?.endDate ?? "");
      setCheckInTime("");
      setCheckOutTime("");
      setUrl("");
      setMapUrl("");
      setConfirmationUrl("");
      setDocuments([]);
      setNotes("");
    }
    setErr(null);
  }, [state.open, stay, state, cities]);

  if (!state.open) return null;

  const city = cities.find((row) => row.id === cityId) ?? initialCity;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErr("Name is required.");
      return;
    }
    if (!city) {
      setErr("Pick a city for this hotel.");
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
    const filledMap = mapUrl.trim() || googleMapsSearchUrl(trimmed, city.name);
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
        cityId: city.id,
        name: trimmed,
        checkIn: checkIn || null,
        checkOut: checkOut || null,
        checkInTime: checkInTime || null,
        checkOutTime: checkOutTime || null,
        url: safeUrl,
        mapUrl: safeMap,
        confirmationUrl: confirmationUrl.trim() ? safeHttpUrl(confirmationUrl.trim()) : null,
        confirmationImageId: firstImageId(documents),
        documents,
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
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit hotel" : "Add a hotel"}
      icon={city ? <CityLineMark name={city.name} size={28} /> : <BedIcon className="h-5 w-5 text-[var(--ink)]" />}
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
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
                const picked = cities.find((row) => row.id === next);
                if (state.mode === "create" && picked) {
                  if (!checkIn) setCheckIn(picked.startDate ?? "");
                  if (!checkOut) setCheckOut(picked.endDate ?? "");
                }
              }}
            >
              {cities.length === 0 ? <option value="">No cities yet</option> : null}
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
          <FormRow label="Link" htmlFor="stay-url">
            <FormInput id="stay-url" {...iosField.url} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </FormRow>
          <FormRow label="Confirm" htmlFor="stay-confirm">
            <FormInput
              id="stay-confirm"
              {...iosField.url}
              value={confirmationUrl}
              onChange={(e) => setConfirmationUrl(e.target.value)}
              placeholder="https://"
            />
          </FormRow>
          <FormRow label="Map" htmlFor="stay-map">
            <FormInput id="stay-map" {...iosField.url} value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://" />
          </FormRow>
          <FormStack label="Notes" htmlFor="stay-notes">
            <FormTextarea id="stay-notes" {...iosField.sentences} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormStack>
        </FormGroup>
        <DocumentAttach documents={documents} onChange={setDocuments} onError={setErr} linkFieldId="stay-confirm" />
        <FormActions
          saving={saving}
          deleting={deleting}
          onDelete={state.mode === "edit" ? () => void handleDelete() : undefined}
        />
      </form>
    </ModalSheet>
  );
}
