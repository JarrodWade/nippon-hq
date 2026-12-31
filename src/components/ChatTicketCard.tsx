"use client";

import { lazy, Suspense, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Bootstrap, ChatMessage, ChatTicket } from "@/lib/contract";
import { participates } from "@/lib/flight-people";
import { buildJourney } from "@/lib/journey";
import { activityDate, suggestTicketActivity } from "@/lib/ticket-activity";
import { ApiClientError, apiJson } from "./api";
import { FormGroup, FormInput, FormRow, FormSelect } from "./FormBits";
import { ModalSheet } from "./StationBadge";
import { TicketIcon } from "./TripIcons";

const IdeaEditor = lazy(() => import("./IdeaEditor").then(m => ({ default: m.IdeaEditor })));
const primary = "min-h-11 rounded-full bg-[var(--tokyo)] px-4 text-sm font-bold text-black disabled:opacity-50";

type Props = {
  trip: string;
  data: Bootstrap;
  photo: ChatMessage;
  draft?: ChatTicket;
  onSaved: () => void;
  onClose?: () => void;
};

export function ChatTicketCard({ trip, data, photo, draft, onSaved, onClose }: Props) {
  const [editing, setEditing] = useState(!!onClose);
  const [creating, setCreating] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [name, setName] = useState(draft?.name ?? "");
  const [date, setDate] = useState(draft?.date ?? "");
  const [choice, setChoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wallet = "/trips/" + encodeURIComponent(trip) + "/wallet";
  const activities = useMemo(() => data.ideas.filter(i => !i.isSample && participates(i, data))
    .map(i => ({ id: i.id, title: i.title, scheduledDate: activityDate(i, data.cities) })), [data]);
  const match = choice === undefined
    ? suggestTicketActivity([{ name, date: date || null }], activities)
    : activities.find(i => i.id === choice);
  const user = data.me?.id;
  if (!user || !photo.imageUrl || photo.author?.id !== user) return null;
  if (photo.ticketSaved || draft?.live) return <a className="journey-action inline-flex min-h-11 items-center gap-2" href={wallet}>
    <TicketIcon className="size-4" />{photo.ticketSaved ? "Saved in Wallet →" : "Open Wallet →"}
  </a>;

  function close() {
    setEditing(false);
    onClose?.();
  }

  async function save() {
    if (busy || !user || !name.trim()) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("details", JSON.stringify({
      name: name.trim(), date: date || null, ideaId: match?.id ?? null,
      chatMessageId: photo.id, documentId: null, viewerIds: [], url: null,
    }));
    try {
      await apiJson("/api/tickets", {
        method: "POST", body: form, headers: { "x-nippon-trip": trip, "x-wallet-owner": user },
      });
    } catch (err) {
      // A previous request may have committed before the connection dropped.
      if (!(err instanceof ApiClientError && err.status === 409)) {
        setError(err instanceof Error ? err.message : "Couldn’t save this ticket. Try again.");
        return;
      }
    } finally { setBusy(false); }
    onSaved();
  }

  if (creating) return createPortal(<Suspense fallback={<p role="status">Opening activity…</p>}>
    <IdeaEditor cities={data.cities} days={buildJourney(data, data).days}
      state={{ open: true, create: true, cityId: null, date }}
      ticket={{ title: name.trim(), time: draft?.time || "", onCreated: idea => {
        setChoice(idea.id);
        if (!name.trim()) setName(idea.title);
        if (!date && idea.scheduledDate) setDate(idea.scheduledDate);
      } }} onClose={() => setCreating(false)} />
  </Suspense>, document.body);

  const failure = error && <p className="mt-2 text-sm text-[var(--danger)]" role="alert">{error}</p>;
  if (editing) return createPortal(<ModalSheet open focusPanel title="Save ticket" subtitle="Only you can see this ticket."
    onClose={close} dismissible={!busy}>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <img src={photo.imageUrl} alt="Ticket screenshot" className="mx-auto max-h-[28dvh] max-w-full rounded-xl object-contain" />
        <FormGroup>
          <FormRow label="Name"><FormInput required maxLength={120} placeholder="Event or venue" value={name}
            onChange={e => setName(e.target.value)} /></FormRow>
          <FormRow label="Date"><FormInput type="date" value={date} onChange={e => setDate(e.target.value)} /></FormRow>
          <FormRow label="Activity"><FormSelect aria-label="Activity" value={match?.id ?? ""} onChange={e => {
            const selected = activities.find(a => a.id === e.target.value);
            setChoice(e.target.value);
            if (selected && !name.trim()) setName(selected.title.slice(0, 120));
            if (!date && selected?.scheduledDate) setDate(selected.scheduledDate);
          }}>
            <option value="">None</option>
            {activities.map(a => <option key={a.id} value={a.id}>{a.title}{a.scheduledDate && a.scheduledDate !== date && " · " + a.scheduledDate}</option>)}
          </FormSelect></FormRow>
        </FormGroup>
        {date && match?.scheduledDate && date !== match.scheduledDate &&
          <p className="text-sm text-[var(--danger)]">This activity is on {match.scheduledDate}. Check the ticket date.</p>}
        {!match && <button type="button" className="journey-action min-h-11" onClick={() => setCreating(true)}>+ Create shared activity</button>}
        {failure}
        <button type="submit" className={primary + " w-full"} disabled={!name.trim()}>{busy ? "Saving…" : "Save ticket"}</button>
      </fieldset>
    </form>
  </ModalSheet>, document.body);

  if (dismissed) return <button className="journey-action min-h-11" onClick={() => setDismissed(false)}>Review ticket</button>;
  return <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm">
    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
      <TicketIcon className="size-4" /> Wallet · Only me
    </div>
    <strong className="mt-1 block break-words text-base">{name}</strong>
    <p>{[date && new Date(date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      draft?.time].filter(Boolean).join(" · ") || "No date"}</p>
    {match && <p className="mt-1 break-words">Link to {match.title}{!date && match.scheduledDate && " · " + match.scheduledDate}</p>}
    {failure}
    <div className="mt-2 flex flex-wrap items-center gap-x-3">
      <button disabled={busy || !name.trim()} className={primary} onClick={() => void save()}>{busy ? "Saving…" : "Save ticket"}</button>
      <button disabled={busy} className="journey-action min-h-11" onClick={() => setEditing(true)}>Edit</button>
      <button disabled={busy} className="min-h-11 font-semibold text-[var(--ink-muted)]" onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  </div>;
}
