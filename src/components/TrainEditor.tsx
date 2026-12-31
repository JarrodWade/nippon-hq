"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Train, PhotoBooking } from "@/lib/contract";
import { overnightArriveDate } from "@/lib/train-display";
import { BookingFields, SchedulePicker } from "./BookingFields";
import { useBooking } from "./booking-form";
import { apiJson } from "./api";
import { FormActions, FormGroup, FormInput, FormRow, iosField } from "./FormBits";
import { ModalSheet } from "./StationBadge";
import { TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type TrainEditorState = { open: false } | { open: true; train?: Train };

export function TrainEditor({ state, onClose, photo }: { photo?: PhotoBooking; state: TrainEditorState; onClose: () => void }) {
  const { requireMember, toastUndo, refresh } = useTrip();
  const train = state.open ? state.train : undefined;
  const booking = useBooking("train", state.open, train);
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState("");
  const [departTime, setDepartTime] = useState("");
  const [arriveTime, setArriveTime] = useState("");
  const [arriveDate, setArriveDate] = useState("");
  const [trainName, setTrainName] = useState("");
  const [trainNumber, setTrainNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!state.open) return;
    setOrigin(photo?.origin ?? train?.origin ?? "");
    setDestination(photo?.destination ?? train?.destination ?? "");
    setDate(photo?.date ?? train?.date ?? "");
    setDepartTime(photo?.time ?? train?.departTime ?? "");
    setArriveTime(photo?.endTime ?? train?.arriveTime ?? "");
    setArriveDate(photo?.endDate ?? train?.arriveDate ?? "");
    setTrainName(train?.trainName ?? photo?.name ?? "");
    setTrainNumber(photo?.number ?? train?.trainNumber ?? "");
    setErr(null);
    // Seed once when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, train]);

  if (!state.open) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember() || saving || booking.uploading) return;
    if (!origin.trim() || !destination.trim()) {
      setErr("Origin and destination stations are required.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const rideDate = date.trim() || null;
      const body = booking.payload({
        origin: origin.trim(),
        destination: destination.trim(),
        date: rideDate,
        departTime: departTime.trim() || null,
        arriveTime: arriveTime.trim() || null,
        arriveDate: train && (train.arriveDate ?? "") === arriveDate && train.date === rideDate &&
          (train.departTime ?? "") === departTime && (train.arriveTime ?? "") === arriveTime
          ? train.arriveDate : arriveDate.trim() || overnightArriveDate(rideDate, departTime.trim() || null, arriveTime.trim() || null),
        trainName: trainName.trim(),
        trainNumber: trainNumber.trim(),
      });
      if (train) {
        const res = await apiJson<{ changeId: number | null }>(`/api/trains/${encodeURIComponent(train.id)}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toastUndo("Train updated", booking.privateEdit ? null : res.changeId);
      } else {
        const res = await apiJson<{ changeId: number | null }>("/api/trains", {
          method: "POST",
          body: JSON.stringify(body),
        });
        toastUndo("Train added", booking.privateEdit ? null : res.changeId);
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
    if (!train || !requireMember() || !booking.confirmDelete()) return;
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
      icon={<TrainIcon className="h-5 w-5" />}
      dismissible={!saving && !booking.uploading}
      onClose={() => { if (booking.allowClose()) onClose(); }}
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        <SchedulePicker form={booking} />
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
        <FormGroup title="Train" icon={<TrainIcon className="h-3.5 w-3.5" />}>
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
        </FormGroup>
        <BookingFields form={booking} />
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
        <FormActions saving={saving || booking.uploading} onDelete={booking.canDelete && !booking.draft ? () => void remove() : undefined} />
      </form>
    </ModalSheet>
  );
}
