"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Train, TripDocument } from "@/lib/contract";
import { overnightArriveDate } from "@/lib/train-display";
import { apiJson } from "./api";
import { DocumentAttach } from "./DocumentAttach";
import { FormActions, FormGroup, FormInput, FormRow, FormStack, FormTextarea, iosField } from "./FormBits";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type TrainEditorState = { open: false } | { open: true; train?: Train };

export function TrainEditor({ state, onClose }: { state: TrainEditorState; onClose: () => void }) {
  const { requireMember, toastUndo, refresh } = useTrip();
  const train = state.open ? state.train : undefined;
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState("");
  const [departTime, setDepartTime] = useState("");
  const [arriveTime, setArriveTime] = useState("");
  const [arriveDate, setArriveDate] = useState("");
  const [seat, setSeat] = useState("");
  const [trainName, setTrainName] = useState("");
  const [trainNumber, setTrainNumber] = useState("");
  const [car, setCar] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [confirmationUrl, setConfirmationUrl] = useState("");
  const [documents, setDocuments] = useState<TripDocument[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!state.open) return;
    setOrigin(train?.origin ?? "");
    setDestination(train?.destination ?? "");
    setDate(train?.date ?? "");
    setDepartTime(train?.departTime ?? "");
    setArriveTime(train?.arriveTime ?? "");
    setArriveDate(train?.arriveDate ?? train?.date ?? "");
    setSeat(train?.seat ?? "");
    setTrainName(train?.trainName ?? "");
    setTrainNumber(train?.trainNumber ?? "");
    setCar(train?.car ?? "");
    setConfirmation(train?.confirmation ?? "");
    setConfirmationUrl(train?.confirmationUrl ?? "");
    setDocuments(train?.documents ?? []);
    setNotes(train?.notes ?? "");
    setErr(null);
    // Seed once when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, train]);

  if (!state.open) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    if (!origin.trim() || !destination.trim()) {
      setErr("Origin and destination stations are required.");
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
      const rideDate = date.trim() || null;
      const body = {
        origin: origin.trim(),
        destination: destination.trim(),
        date: rideDate,
        departTime: departTime.trim() || null,
        arriveTime: arriveTime.trim() || null,
        arriveDate: arriveDate.trim() || overnightArriveDate(rideDate, departTime.trim() || null, arriveTime.trim() || null),
        seat: seat.trim(),
        trainName: trainName.trim(),
        trainNumber: trainNumber.trim(),
        car: car.trim(),
        confirmation: confirmation.trim(),
        confirmationUrl: safeUrl,
        documents,
        notes: notes.trim(),
      };
      if (train) {
        const res = await apiJson<{ changeId: number | null }>(`/api/trains/${encodeURIComponent(train.id)}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toastUndo("Train updated", res.changeId);
      } else {
        const res = await apiJson<{ changeId: number | null }>("/api/trains", {
          method: "POST",
          body: JSON.stringify(body),
        });
        toastUndo("Train added", res.changeId);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save train.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!train || !requireMember()) return;
    setSaving(true);
    try {
      const res = await apiJson<{ changeId: number | null }>(`/api/trains/${encodeURIComponent(train.id)}`, {
        method: "DELETE",
      });
      toastUndo("Train removed", res.changeId);
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove train.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet
      open
      title={train ? "Edit train" : "Add train"}
      icon={<TrainIcon className="h-5 w-5 text-[var(--ink)]" />}
      onClose={onClose}
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
        <FormGroup title="Stations" icon={<TrainIcon className="h-3.5 w-3.5" />}>
          <FormRow label="From" htmlFor="train-origin">
            <FormInput id="train-origin" {...iosField.words} value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Hakone" />
          </FormRow>
          <FormRow label="To" htmlFor="train-destination">
            <FormInput
              id="train-destination"
              {...iosField.words}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Kyoto"
            />
          </FormRow>
        </FormGroup>
        <FormGroup title="Ride">
          <FormRow label="Date" htmlFor="train-date">
            <FormInput id="train-date" {...iosField.date} value={date} onChange={(e) => setDate(e.target.value)} />
          </FormRow>
          <FormRow label="Departs" htmlFor="train-depart-time">
            <FormInput id="train-depart-time" {...iosField.time} value={departTime} onChange={(e) => setDepartTime(e.target.value)} />
          </FormRow>
          <FormRow label="Arrives" htmlFor="train-arrive-time">
            <FormInput id="train-arrive-time" {...iosField.time} value={arriveTime} onChange={(e) => setArriveTime(e.target.value)} />
          </FormRow>
          <FormRow label="Arrive date" htmlFor="train-arrive-date">
            <FormInput id="train-arrive-date" {...iosField.date} value={arriveDate} onChange={(e) => setArriveDate(e.target.value)} />
          </FormRow>
        </FormGroup>
        <FormGroup title="Seats" icon={<TrainIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Train" htmlFor="train-name">
            <FormInput id="train-name" {...iosField.words} value={trainName} onChange={(e) => setTrainName(e.target.value)} placeholder="Nozomi" />
          </FormRow>
          <FormRow label="Number" htmlFor="train-number">
            <FormInput
              id="train-number"
              {...iosField.characters}
              value={trainNumber}
              onChange={(e) => setTrainNumber(e.target.value)}
              placeholder="23"
            />
          </FormRow>
          <FormRow label="Car" htmlFor="train-car">
            <FormInput id="train-car" {...iosField.characters} value={car} onChange={(e) => setCar(e.target.value)} placeholder="8" />
          </FormRow>
          <FormRow label="Seat" htmlFor="train-seat">
            <FormInput id="train-seat" {...iosField.characters} value={seat} onChange={(e) => setSeat(e.target.value)} placeholder="12A" />
          </FormRow>
        </FormGroup>
        <FormGroup title="Booking" icon={<TrainIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Confirm" htmlFor="train-confirm-code">
            <FormInput
              id="train-confirm-code"
              {...iosField.characters}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="1234-5678"
            />
          </FormRow>
          <FormRow label="Link" htmlFor="train-confirm">
            <FormInput
              id="train-confirm"
              {...iosField.url}
              value={confirmationUrl}
              onChange={(e) => setConfirmationUrl(e.target.value)}
              placeholder="https://"
            />
          </FormRow>
          <FormStack label="Notes" htmlFor="train-notes">
            <FormTextarea id="train-notes" {...iosField.sentences} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </FormStack>
        </FormGroup>
        <DocumentAttach documents={documents} onChange={setDocuments} onError={setErr} linkFieldId="train-confirm" />
        <FormActions saving={saving} onDelete={train ? () => void remove() : undefined} />
      </form>
    </ModalSheet>
  );
}
