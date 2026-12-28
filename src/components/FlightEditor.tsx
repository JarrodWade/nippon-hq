"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Flight, TripDocument } from "@/lib/contract";
import { joinFlightPlace, joinFlightWhen, parseFlightPlace, parseFlightWhen } from "@/lib/flight-display";
import { assignedNames, formatTravelers, wholeGroup } from "@/lib/flight-people";
import { apiJson } from "./api";
import { DocumentAttach } from "./DocumentAttach";
import { FormActions, FormGroup, FormInput, FormRow, FormStack, FormTextarea, iosField } from "./FormBits";
import { MemberAvatar } from "./MemberAvatar";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { FlightIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type FlightEditorState = { open: false } | { open: true; flight?: Flight };

export function FlightEditor({ state, onClose }: { state: FlightEditorState; onClose: () => void }) {
  const { bootstrap, requireMember, toastUndo, refresh } = useTrip();
  const members = bootstrap?.members ?? [];
  const flight = state.open ? state.flight : undefined;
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
  const [confirmation, setConfirmation] = useState("");
  const [confirmationUrl, setConfirmationUrl] = useState("");
  const [documents, setDocuments] = useState<TripDocument[]>([]);
  const [changedPeople, setChangedPeople] = useState(false);
  const [assigned, setAssigned] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!state.open) return;
    const from = parseFlightPlace(flight?.fromPlace ?? "");
    const to = parseFlightPlace(flight?.toPlace ?? "");
    const depart = parseFlightWhen(flight?.departAt);
    const arrive = parseFlightWhen(flight?.arriveAt);
    setAirline(flight?.airline ?? "");
    setFlightNumber(flight?.flightNumber ?? "");
    setFromCode(from.code);
    setFromCity(from.city);
    setToCode(to.code);
    setToCity(to.city);
    setDepartDate(depart.date);
    setDepartTime(depart.time);
    setArriveDate(arrive.date);
    setArriveTime(arrive.time);
    setConfirmation(flight?.confirmation ?? "");
    setConfirmationUrl(flight?.confirmationUrl ?? "");
    setDocuments(flight?.documents ?? []);
    setChangedPeople(false);
    setAssigned(assignedNames(flight?.travelers ?? "", bootstrap?.members ?? []));
    setNotes(flight?.notes ?? "");
    setErr(null);
    // Seed once when the sheet opens. A later member poll should not wipe the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, flight]);

  if (!state.open) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const fromPlace = joinFlightPlace(fromCode, fromCity);
    const toPlace = joinFlightPlace(toCode, toCity);
    if (!fromPlace || !toPlace) {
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
        fromPlace,
        toPlace,
        departAt: joinFlightWhen(departDate, departTime),
        arriveAt: joinFlightWhen(arriveDate, arriveTime),
        confirmation: confirmation.trim(),
        confirmationUrl: safeUrl,
        documents,
        // Preserve the original ticket names when editing unrelated details.
        ...((!flight || changedPeople) && { travelers: formatTravelers(assigned) }),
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
    <ModalSheet
      open
      title={flight ? "Edit flight" : "Add flight"}
      icon={<FlightIcon className="h-5 w-5" />}
      onClose={onClose}
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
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
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            <FlightIcon className="h-3.5 w-3.5" />
            Who is on this flight
          </p>
          {flight && !changedPeople && !wholeGroup(flight.travelers) && !assigned.length ? (
            <p className="mb-2 break-words px-1 text-xs text-[var(--ink-secondary)]">
              Ticket names · {flight.travelers}. Choose travelers below to replace these names or
              <button type="button" className="min-h-11 px-1 font-bold text-[var(--osaka)]" onClick={() => setChangedPeople(true)}>use Everyone</button>
            </p>
          ) : (
            <p className="mb-2 px-1 text-xs text-[var(--ink-muted)]">Leave everyone unchecked if the flight is for the whole group.</p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {members.map((member) => {
              const on = assigned.includes(member.name);
              return (
                <button
                  key={member.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setChangedPeople(true);
                    setAssigned((prev) => (prev.includes(member.name) ? prev.filter((name) => name !== member.name) : [...prev, member.name]));
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold ${
                    on ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  }`}
                >
                  <MemberAvatar id={member.id} name={member.name} photoUrl={member.photoUrl} size={20} />
                  {member.name}
                </button>
              );
            })}
          </div>
        </div>
        <FormGroup title="Booking" icon={<FlightIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Confirm" htmlFor="flight-confirm-code">
            <FormInput
              id="flight-confirm-code"
              {...iosField.characters}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="HX3780"
            />
          </FormRow>
          <FormRow label="Link" htmlFor="flight-confirm">
            <FormInput
              id="flight-confirm"
              {...iosField.url}
              value={confirmationUrl}
              onChange={(e) => setConfirmationUrl(e.target.value)}
              placeholder="https://"
            />
          </FormRow>
          <FormStack label="Notes" htmlFor="flight-notes">
            <FormTextarea id="flight-notes" {...iosField.sentences} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </FormStack>
        </FormGroup>
        <DocumentAttach documents={documents} onChange={setDocuments} onError={setErr} linkFieldId="flight-confirm" />
        <FormActions saving={saving} onDelete={flight ? () => void remove() : undefined} />
      </form>
    </ModalSheet>
  );
}
