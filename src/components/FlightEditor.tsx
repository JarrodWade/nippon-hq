"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Flight, PhotoBooking } from "@/lib/contract";
import { joinFlightPlace, joinFlightWhen, parseFlightPlace, parseFlightWhen } from "@/lib/flight-display";
import { BookingFields, SchedulePicker } from "./BookingFields";
import { useBooking } from "./booking-form";
import { apiJson } from "./api";
import { FormActions, FormGroup, FormInput, FormRow, iosField } from "./FormBits";
import { ModalSheet } from "./StationBadge";
import { FlightIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type FlightEditorState = { open: false } | { open: true; flight?: Flight };

export function FlightEditor({ state, onClose, photo }: { photo?: PhotoBooking; state: FlightEditorState; onClose: () => void }) {
  const { requireMember, toastUndo, refresh } = useTrip();
  const flight = state.open ? state.flight : undefined;
  const booking = useBooking("flight", state.open, flight);
  const [airline, setAirline] = useState("");
  const [flightNumber, setFlightNumber] = useState("");
  const [fromCode, setFromCode] = useState("");
  const [fromCity, setFromCity] = useState("");
  const [toCode, setToCode] = useState("");
  const [toCity, setToCity] = useState("");
  const [departDate, setDepartDate] = useState("");
  const [departTime, setDepartTime] = useState("");
  const [arriveDate, setArriveDate] = useState("");
  const [arriveTime, setArriveTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!state.open) return;
    const from = parseFlightPlace(photo?.origin ?? flight?.fromPlace ?? "");
    const to = parseFlightPlace(photo?.destination ?? flight?.toPlace ?? "");
    const depart = parseFlightWhen(flight?.departAt);
    const arrive = parseFlightWhen(flight?.arriveAt);
    setAirline(flight?.airline ?? photo?.name ?? "");
    setFlightNumber(photo?.number ?? flight?.flightNumber ?? "");
    setFromCode(from.code);
    setFromCity(from.city);
    setToCode(to.code);
    setToCity(to.city);
    setDepartDate(photo?.date ?? depart.date);
    setDepartTime(photo?.time ?? depart.time);
    setArriveDate(photo?.endDate ?? arrive.date);
    setArriveTime(photo?.endTime ?? arrive.time);
    setErr(null);
    // Seed once when the sheet opens. A later member poll should not wipe the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, flight]);

  if (!state.open) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember() || saving || booking.uploading) return;
    // Keep the original wire spelling and timezone on a ticket-only edit.
    function place(raw: string | undefined, code: string, city: string) {
      const before = parseFlightPlace(raw);
      return raw && code === before.code && city === before.city ? raw : joinFlightPlace(code, city);
    }
    function when(raw: string | null | undefined, date: string, time: string) {
      const before = parseFlightWhen(raw);
      return raw && date === before.date && time === before.time ? raw : joinFlightWhen(date, time);
    }
    const fromPlace = place(flight?.fromPlace, fromCode, fromCity);
    const toPlace = place(flight?.toPlace, toCode, toCity);
    if (!fromPlace || !toPlace) {
      setErr("From and to are required.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const body = booking.payload({
        airline: airline.trim(),
        flightNumber: flightNumber.trim(),
        fromPlace,
        toPlace,
        departAt: when(flight?.departAt, departDate, departTime),
        arriveAt: when(flight?.arriveAt, arriveDate, arriveTime),
      });
      if (flight) {
        const res = await apiJson<{ changeId: number | null }>(`/api/flights/${encodeURIComponent(flight.id)}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toastUndo("Flight updated", booking.privateEdit ? null : res.changeId);
      } else {
        const res = await apiJson<{ changeId: number | null }>("/api/flights", {
          method: "POST",
          body: JSON.stringify(body),
        });
        toastUndo("Flight added", booking.privateEdit ? null : res.changeId);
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
    if (!flight || !requireMember() || !booking.confirmDelete()) return;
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
    <ModalSheet
      open
      title={flight ? "Edit flight" : "Add flight"}
      icon={<FlightIcon className="h-5 w-5" />}
      dismissible={!saving && !booking.uploading}
      onClose={() => { if (booking.allowClose()) onClose(); }}
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        <SchedulePicker form={booking} />
        <FormGroup title="Flight" icon={<FlightIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Airline" htmlFor="flight-airline">
            <FormInput id="flight-airline" {...iosField.words} value={airline} onChange={(e) => setAirline(e.target.value)} placeholder="United" />
          </FormRow>
          <FormRow label="Number" htmlFor="flight-number">
            <FormInput
              id="flight-number"
              {...iosField.characters}
              value={flightNumber}
              onChange={(e) => setFlightNumber(e.target.value)}
              placeholder="2096"
            />
          </FormRow>
        </FormGroup>
        <FormGroup title="From" icon={<FlightIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Airport" htmlFor="flight-from-code">
            <FormInput
              id="flight-from-code"
              {...iosField.characters}
              value={fromCode}
              onChange={(e) => setFromCode(e.target.value.toUpperCase())}
              placeholder="PHX"
              maxLength={3}
            />
          </FormRow>
          <FormRow label="City" htmlFor="flight-from-city">
            <FormInput id="flight-from-city" {...iosField.words} value={fromCity} onChange={(e) => setFromCity(e.target.value)} placeholder="Phoenix" />
          </FormRow>
        </FormGroup>
        <FormGroup title="To" icon={<FlightIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Airport" htmlFor="flight-to-code">
            <FormInput
              id="flight-to-code"
              {...iosField.characters}
              value={toCode}
              onChange={(e) => setToCode(e.target.value.toUpperCase())}
              placeholder="LAX"
              maxLength={3}
            />
          </FormRow>
          <FormRow label="City" htmlFor="flight-to-city">
            <FormInput id="flight-to-city" {...iosField.words} value={toCity} onChange={(e) => setToCity(e.target.value)} placeholder="Los Angeles" />
          </FormRow>
        </FormGroup>
        <FormGroup title="Departs">
          <FormRow label="Date" htmlFor="flight-depart-date">
            <FormInput id="flight-depart-date" {...iosField.date} value={departDate} onChange={(e) => setDepartDate(e.target.value)} />
          </FormRow>
          <FormRow label="Time" htmlFor="flight-depart-time">
            <FormInput id="flight-depart-time" {...iosField.time} value={departTime} onChange={(e) => setDepartTime(e.target.value)} />
          </FormRow>
        </FormGroup>
        <FormGroup title="Arrives">
          <FormRow label="Date" htmlFor="flight-arrive-date">
            <FormInput id="flight-arrive-date" {...iosField.date} value={arriveDate} onChange={(e) => setArriveDate(e.target.value)} />
          </FormRow>
          <FormRow label="Time" htmlFor="flight-arrive-time">
            <FormInput id="flight-arrive-time" {...iosField.time} value={arriveTime} onChange={(e) => setArriveTime(e.target.value)} />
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
