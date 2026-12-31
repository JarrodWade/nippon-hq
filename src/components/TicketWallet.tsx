"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bootstrap } from "@/lib/contract";
import { calendarDateInZone } from "@/lib/dates";
import { ticketSuggestions, type TicketSuggestion } from "@/lib/ticket-suggestions";
import type { WalletTicket } from "@/lib/wallet-ticket";
import { FormGroup } from "./FormBits";
import { ModalSheet } from "./StationBadge";
import { readTickets, TicketFiles, TicketThumb } from "./TicketFiles";
import { TicketEditor } from "./TicketEditor";
import { MoreIcon, PlusIcon, TicketIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

type Mode = "new" | "documents" | { edit: WalletTicket } | { suggestion: TicketSuggestion };
const dateLabel = (date: string) => new Date(date + "T12:00").toLocaleDateString("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric",
});

export function TicketWallet({ trip, user, data }: { trip: string; user: string; data: Bootstrap }) {
  const { refresh } = useTrip();
  const [tickets, setTickets] = useState<WalletTicket[]>();
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<Mode>();
  const [selected, setSelected] = useState("");
  const [generation, setGeneration] = useState(0);
  const reload = useCallback(() => setGeneration(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setProblem("");
    readTickets(trip, user, controller.signal).then(result => {
      if (!controller.signal.aborted) setTickets(result.tickets);
    }).catch(err => {
      if (controller.signal.aborted) return;
      setTickets(undefined);
      setProblem(err instanceof Error ? err.message : "Couldn’t load tickets.");
    });
    const onVisible = () => { if (!document.hidden) reload(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [trip, user, generation, reload, data.walletRevision]);

  const docs = useMemo(() => {
    const saved = new Set(tickets?.map(t => t.documentId));
    return ticketSuggestions(data.documents).filter(s => !saved.has(s.documentId))
      .sort((a, b) => Number(b.suggested) - Number(a.suggested));
  }, [data.documents, tickets]);
  const suggested = docs.filter(s => s.suggested).length;
  const suggestion = mode && typeof mode === "object" && "suggestion" in mode ? mode.suggestion : undefined;
  const email = suggestion && !suggestion.url && data.documents.find(d => d.id === suggestion.documentId)?.sourceInboundId;
  const today = calendarDateInZone(data.cities[0]?.timeZone || (data.trip.destinationCountry === "JP" ?
    "Asia/Tokyo" : Intl.DateTimeFormat().resolvedOptions().timeZone));
  const current = tickets?.filter(t => !t.date || t.date >= today) ?? [];
  const past = tickets?.filter(t => t.date && t.date < today).reverse() ?? [];
  const ordered = [...current, ...past];

  function open(next?: Mode) { setNotice(""); setMode(next); }
  function changed(message: string) {
    setNotice(message);
    setMode(undefined);
    reload();
    void refresh();
  }
  function row(t: WalletTicket) {
    const mine = user === t.ownerId;
    const owner = data.members.find(m => m.id === t.ownerId);
    const access = mine ? t.viewerIds.length ? "Shared with " + t.viewerIds.length : "Only me" : "From " + (owner?.name || "trip member");
    const content = <>
      <TicketThumb ticket={t} trip={trip} />
      <span className="min-w-0 flex-1">
        <strong className="block truncate">{t.name}</strong>
        <span className="block text-xs text-[var(--ink-muted)]">{t.date ? t.date === today ? "Today" : dateLabel(t.date) : "No date"} · {access}</span>
        {t.url && <span className="block truncate text-xs text-[var(--ink-secondary)]">Online · {new URL(t.url).hostname} ↗</span>}
      </span>
    </>;
    const style = "flex min-w-0 flex-1 items-center gap-3 p-3 text-left";
    return <div key={t.id} className="flex items-center">
      {t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer" className={style}>{content}</a> :
        <button className={style} onClick={() => setSelected(t.id)}>{content}</button>}
      {mine && <button className="grid size-12 shrink-0 place-items-center text-[var(--ink-secondary)]"
        aria-label={"Edit or share " + t.name} onClick={() => open({ edit: t })}><MoreIcon className="size-5" /></button>}
    </div>;
  }
  return <>
    <div className="mt-4 flex items-center justify-between gap-2">
      <h1 className="text-2xl font-extrabold tracking-tight">My tickets</h1>
      <button className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--tokyo)] px-3 text-sm font-bold text-black disabled:opacity-50"
        disabled={!tickets} onClick={() => open("new")}><PlusIcon className="size-4" /> Ticket</button>
    </div>
    <p className="mt-1 text-sm text-[var(--ink-muted)]">Private unless you choose who can view a ticket.</p>
    {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
    {problem ? <p role="alert">{problem} <button className="journey-action" onClick={reload}>Retry</button></p> :
      !tickets ? <p className="mt-4">Opening tickets…</p> : <>
        {docs.length > 0 && <button className="journey-action mt-2 text-sm" onClick={() => open("documents")}>
          {suggested ? "Review " + suggested + " possible ticket" + (suggested === 1 ? "" : "s") + " in Documents" : "Add from Documents"} ›
        </button>}
        <div className="mt-4 space-y-3">
          {!ordered.length && <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-6 py-8 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--tokyo)]/10 text-[var(--tokyo)]"><TicketIcon className="size-8" /></div>
            <h2 className="mt-3 text-lg font-bold">Ready at the gate</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)]">Add a QR screenshot, PDF or ticket link. Forwarded tickets appear here for review once you approve the email in Documents.</p>
          </div>}
          {!!current.length && <FormGroup>{current.map(row)}</FormGroup>}
          {!!past.length && <details open={!current.length}>
            <summary className="cursor-pointer py-3 text-sm font-semibold">Past tickets · {past.length}</summary>
            <FormGroup>{past.map(row)}</FormGroup>
          </details>}
          {ordered.some(t => t.mime) && <a href={"/offline.html?trip=" + encodeURIComponent(trip)}
            className="journey-action text-sm">Prepare tickets for offline use ↗</a>}
        </div>
      </>}
    {selected && <TicketFiles trip={trip} tickets={ordered} selected={selected} onClose={() => setSelected("")} />}
    {mode === "documents" ? <ModalSheet open title="From Documents" onClose={() => open()} focusPanel
      subtitle="Save a separate copy or issuer link. Review each ticket before sharing.">
      <FormGroup>{docs.map(s => {
        const doc = data.documents.find(d => d.id === s.documentId)!;
        return <button key={s.documentId} onClick={() => open({ suggestion: s })} className="flex w-full items-center gap-3 px-3 py-3 text-left">
          {doc.imageId && doc.mime.startsWith("image/") ?
            <img src={"/api/images/" + encodeURIComponent(doc.imageId)} className="size-12 rounded-lg object-contain" loading="lazy" alt="" /> :
            <TicketIcon className="size-6 shrink-0 text-[var(--tokyo)]" />}
          <span className="min-w-0 flex-1"><strong className="block truncate">{s.name}</strong>
            <span className="block truncate text-xs text-[var(--ink-muted)]">{s.url ? new URL(s.url).hostname + " · Online" : doc.name}</span>
            {s.date && <span className="text-xs">{dateLabel(s.date)}</span>}
          </span>›
        </button>;
      })}</FormGroup>
      {!docs.length && <p>No more files to add.</p>}
    </ModalSheet> : mode && <TicketEditor trip={trip} user={user} data={data}
      existing={mode !== "new" && "edit" in mode ? mode.edit : undefined}
      suggestion={suggestion} siblings={email ? docs.filter(s => !s.url && s.documentId !== suggestion?.documentId &&
        data.documents.some(d => d.id === s.documentId && d.sourceInboundId === email)) : []}
      onDocuments={docs.length ? () => open("documents") : undefined}
      onClose={() => open()} onChanged={changed} />}
  </>;
}
