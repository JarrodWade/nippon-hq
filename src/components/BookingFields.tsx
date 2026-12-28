"use client";

import { useId, useState } from "react";
import type { Member, Reservation, ReservationInput, Rider } from "@/lib/contract";
import { type BookingForm, riderName, type Schedule, scheduleIds } from "./booking-form";
import { DocumentAttach, DocumentThumbs } from "./DocumentAttach";
import { FormGroup, FormInput, FormRow, FormStack, FormTextarea, iosField } from "./FormBits";
import { MemberAvatar } from "./MemberAvatar";
import { ParticipantPicker } from "./ParticipantPicker";
import { safeHttpUrl } from "./safe-url";

const hint = "text-xs leading-relaxed text-[var(--ink-secondary)]";
const action = "inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] px-3 text-sm font-semibold text-[var(--ink)]";
const row = "flex min-h-11 flex-wrap items-center justify-between gap-1 text-sm";

export function SchedulePicker({ form }: { form: BookingForm }) {
  const { kind, participants, item } = form;
  return <div className="space-y-2">
    <ParticipantPicker members={form.members} value={participants} meId={form.meId}
      label={kind === "stay" ? "Who’s staying" : kind === "flight" ? "Who’s flying" : "Who’s traveling"}
      onChange={form.setSelection} />
    {participants?.length === 0 && <p className={hint + " [overflow-wrap:anywhere]"}>
      {item?.travelers ? "Ticket names · " + item.travelers + ". Check who’s traveling." : "Select at least one traveler."}
    </p>}
    <p className={hint}>This sets whose Journey shows the plan. {participants === null && "Everyone includes future members. "}Ticket access is separate.</p>
  </div>;
}

function riderLabel(rider: Rider, members: Member[]) {
  return [riderName(rider.memberId, members), rider.car && "Car " + rider.car,
    rider.seat && "Seat " + rider.seat, rider.room && "Room " + rider.room].filter(Boolean).join(" · ");
}

function PrivateDetails({ ticket }: { ticket: Reservation }) {
  const [copied, setCopied] = useState("");
  if (!ticket.canView) return null;
  const link = safeHttpUrl(ticket.confirmationUrl);
  return <div className="space-y-1.5">
    {ticket.confirmation && <div className={row}>
      <p className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{ticket.confirmation}</p>
      <button type="button" className={action} onClick={async () => {
        try {
          await navigator.clipboard.writeText(ticket.confirmation!);
          setCopied("Copied");
        } catch { setCopied("Select the code to copy"); }
      }}>{copied || "Copy code"}</button>
    </div>}
    {link && <a href={link} target="_blank" rel="noopener noreferrer" className={action}>Open reservation ↗</a>}
    {ticket.notes && <p className={hint + " whitespace-pre-wrap [overflow-wrap:anywhere]"}>{ticket.notes}</p>}
    <DocumentThumbs documents={ticket.documents ?? []} compact />
    {ticket.canManage && !!ticket.originals?.length && <>
      <p className={hint}>Original files · Only you</p>
      <DocumentThumbs documents={ticket.originals} compact />
    </>}
  </div>;
}

// This is also used outside the editor. Only render the specific reservation
// selected, never the top-level private compatibility fields of a shared leg.
export function ReservationList({ item, members, onManage, showSchedule = true }: {
  item: Schedule; members: Member[]; onManage?: (ticket: Reservation) => void; showSchedule?: boolean;
}) {
  const ids = scheduleIds(item, members);
  return <div className="space-y-1.5 [overflow-wrap:anywhere]">
    {showSchedule && <p className={hint}>{ids === null ? "Everyone" : ids.length ?
      ids.map(id => riderName(id,members)).join(", ") : "Check travelers"}</p>}
    {item.reservations?.map((ticket,index) =>
      <div key={ticket.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2">
        <p className={hint}>Reservation {index + 1} · {riderName(ticket.bookerId,members)}{!ticket.canView && " · Private"}</p>
        {ticket.riders.map(r => <p key={r.memberId} className="text-sm font-medium">{riderLabel(r,members)}</p>)}
        {ticket.canView && <div className={row}>
          <details className="min-w-0 flex-1">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Booking details</summary>
            <PrivateDetails key={ticket.revision} ticket={ticket} />
          </details>
          {onManage && ticket.canManage && <button type="button" className={action}
            aria-label={"Edit reservation " + (index+1)} onClick={() => onManage(ticket)}>Edit</button>}
        </div>}
      </div>)}
  </div>;
}

type Editing = { form: BookingForm; draft: ReservationInput };

function Assignments({ form, draft }: Editing) {
  const { members, kind } = form;
  const fields = kind === "stay" ? ["room"] as const : kind === "train" ? ["car", "seat"] as const : ["seat"] as const;
  const label = kind === "stay" ? "Rooms" : kind === "train" ? "Cars & seats" : "Seats";
  const [expanded, setExpanded] = useState(draft.riders.some(r => !!(r.room || r.car || r.seat)));
  return <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{label} · Optional</summary>
    <div className="divide-y divide-[var(--border)]">
      {draft.riders.map(rider => <div key={rider.memberId} className="flex items-center gap-1.5 py-1">
        <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{riderName(rider.memberId,members)}</span>
        {fields.map(field => <FormInput key={field} {...iosField.characters} aria-label={riderName(rider.memberId,members)+" "+field}
          placeholder={field[0].toUpperCase()+field.slice(1)} value={rider[field] ?? ""} maxLength={120}
          className="min-h-11 min-w-0 max-w-[30%] rounded-xl border border-[var(--border-strong)] px-2"
          onChange={e => form.change({riders:draft.riders.map(r => r === rider ? {...r,[field]:e.target.value} : r)})} />)}
      </div>)}
    </div>
  </details>;
}

function Access({ form, draft }: Editing) {
  const holders = draft.holderIds ?? [];
  const viewers = draft.grantIds ?? [];
  const count = holders.length + viewers.length;
  return <details className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] px-3">
    <summary className="min-h-12 cursor-pointer py-3 text-sm font-bold">
      Ticket access · {count ? "You + " + count : "Only you"}
    </summary>
    <p className={hint}>Holders and viewers can open this reservation’s code, link, notes and attached files. Check the entire file before sharing. Only you can edit.</p>
    <div className="my-2 divide-y divide-[var(--border)]">
      {form.members.filter(m => m.id !== form.meId).map(m => {
        const holder = holders.includes(m.id);
        const viewer = viewers.includes(m.id);
        const rider = draft.riders.some(r => r.memberId === m.id);
        return <label key={m.id} className="flex min-h-12 items-center gap-2 py-1">
          <MemberAvatar name={m.name} id={m.id} photoUrl={m.photoUrl} size={24} />
          <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{m.name}</span>
          <span className="relative max-w-[52%]">
          <select className="h-11 w-full appearance-none rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] pl-2 pr-5 text-base"
            aria-label={"Ticket access for " + m.name} value={holder ? "holder" : viewer ? "viewer" : ""}
            onChange={event => {
              const role = event.target.value;
              form.change({
                holderIds: [...holders.filter(id => id !== m.id), ...(role === "holder" ? [m.id] : [])],
                grantIds: [...viewers.filter(id => id !== m.id), ...(role === "viewer" ? [m.id] : [])],
              });
            }}>
            <option value="">No access</option>
            {(rider || holder) && <option value="holder">Holder</option>}
            <option value="viewer">Viewer</option>
          </select>
          <span aria-hidden="true" className="pointer-events-none absolute right-1.5 top-2.5 text-sm">▾</span>
          </span>
        </label>;
      })}
    </div>
    <p className={hint + " pb-3"}>Choose No access and save to revoke online access. Copies already saved offline may remain available.</p>
  </details>;
}

function TicketForm({ form, draft }: Editing) {
  const prefix = useId();
  const { members, change, participants } = form;
  const missing = draft.riders.map(r => r.memberId).filter(id =>
    participants && !participants.includes(id) && members.some(m => m.id === id));
  const originals = form.reservations.find(r => r.id === draft.id && r.canManage)?.originals;
  return <div className="space-y-3">
    <div className={row}>
      <h3 className="font-bold">{draft.id ? "Edit reservation" : "New reservation"}</h3>
      <button type="button" disabled={form.uploading} className={action} onClick={form.cancel}>Cancel</button>
    </div>
    <ParticipantPicker fixed members={members} meId={form.meId} label="Booked for"
      value={draft.riders.map(r => r.memberId)} onChange={next => {
        const ids = next ?? [];
        const removed = draft.riders.filter(r => !ids.includes(r.memberId));
        if (removed.some(r => r.seat || r.car || r.room || draft.holderIds?.includes(r.memberId)) &&
            !window.confirm("Remove the selected traveler’s assignments and holder access when you save?")) return;
        change({ riders: ids.map(memberId => draft.riders.find(r => r.memberId === memberId) ?? { memberId }),
          holderIds: draft.holderIds?.filter(id => ids.includes(id)) });
      }} />
    <p className={hint}>The group sees names and assignments. Ticket access and Journey stay separate.</p>
    {!!missing.length && <div className="space-y-1 rounded-xl bg-[var(--amber-bg)] p-2 text-sm text-[var(--amber-ink)]">
      <p className="[overflow-wrap:anywhere]">Off the schedule · {missing.map(id => riderName(id,members)).join(", ")}</p>
      <button type="button" className={action} onClick={() => form.setSelection([...(participants ?? []), ...missing])}>Include in Journey</button>
    </div>}
    {draft.riders.length > 0 && <Assignments form={form} draft={draft} />}
    <FormGroup title="Private booking details">
      <FormRow label="Code" htmlFor={prefix+"code"}>
        <FormInput id={prefix+"code"} {...iosField.characters} maxLength={500}
          value={draft.confirmation ?? ""} onChange={e => change({confirmation:e.target.value})} />
      </FormRow>
      <FormRow label="Link" htmlFor={prefix+"link"}>
        <FormInput id={prefix+"link"} {...iosField.url} placeholder="https://"
          value={draft.confirmationUrl ?? ""} onChange={e => change({confirmationUrl:e.target.value})} />
      </FormRow>
      <FormStack label="Notes" htmlFor={prefix+"notes"}>
        <FormTextarea id={prefix+"notes"} {...iosField.sentences} rows={2} maxLength={20000}
          value={draft.notes ?? ""} onChange={e => change({notes:e.target.value})} />
      </FormStack>
    </FormGroup>
    <DocumentAttach documents={draft.documents ?? []} onChange={documents => change({documents})}
      onUploading={form.setUploading} onError={form.setError} linkFieldId={prefix+"link"} />
    {!!originals?.length && <div>
      <p className={hint}>Original files · Only you, even if you share this reservation.</p>
      <DocumentThumbs documents={originals} compact />
    </div>}
    <Access form={form} draft={draft} />
  </div>;
}

export function BookingFields({ form }: { form: BookingForm }) {
  if (form.stale) return <p role="alert" className="text-sm text-[var(--danger)]">This booking changed. Close and reopen to review it.</p>;
  return <section aria-label="Reservations" className="space-y-2 border-t border-[var(--border)] pt-3">
    {form.draft ? <TicketForm form={form} draft={form.draft} /> : <>
      {form.item && <ReservationList item={{...form.item,reservations:form.reservations}} members={form.members}
        showSchedule={false} onManage={form.start} />}
      {form.legacyLinks.map((url,index) =>
        <a key={index} href={url} rel="noopener noreferrer" target="_blank" className={action}>Saved link {index + 1} ↗</a>)}
      <button type="button" className={action + " w-full"} onClick={() => form.start()}>+ Add reservation</button>
      <p className={hint}>{form.reservations.length ? "Add a separate booking for this same plan." :
        form.kind === "stay" ? "Optional · Room assignments and private booking details." : "Optional · Seats and private ticket details."}</p>
    </>}
    {form.error && <p role="alert" className="text-sm text-[var(--danger)]">{form.error}</p>}
  </section>;
}
