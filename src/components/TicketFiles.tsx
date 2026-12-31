"use client";

import { useEffect, useState } from "react";
import type { Idea } from "@/lib/contract";
import type { WalletTicket } from "@/lib/wallet-ticket";
import { apiJson } from "./api";
import { DocumentViewer } from "./DocumentViewer";
import { ModalSheet } from "./StationBadge";
import { TicketIcon } from "./TripIcons";

export function readTickets(trip: string, user: string, signal?: AbortSignal) {
  return apiJson<{ tickets: WalletTicket[] }>("/api/tickets", {
    signal, cache: "no-store", headers: { "x-nippon-trip": trip, "x-wallet-owner": user },
  });
}

const fileUrl = (trip: string, id: string) =>
  "/api/tickets?trip=" + encodeURIComponent(trip) + "&id=" + encodeURIComponent(id);

export function TicketThumb({ trip, ticket }: { trip: string; ticket: WalletTicket }) {
  const [failed, setFailed] = useState(false);
  return <span aria-hidden="true" className="grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--tokyo)]/5 text-[var(--tokyo)]">
    {ticket.mime === "application/pdf" ? <span className="text-xs font-extrabold">PDF</span> :
      ticket.mime && !failed ? <img className="size-full object-contain" loading="lazy" alt=""
        src={fileUrl(trip, ticket.id) + "&preview=1"} onError={() => setFailed(true)} /> :
      <TicketIcon className="size-6" />}
  </span>;
}

export function TicketFiles({ trip, tickets, selected, onClose }: {
  trip: string; tickets: WalletTicket[]; selected: string; onClose: () => void;
}) {
  const files = tickets.flatMap(t => t.mime ? [{
    id: t.id, name: t.name, mime: t.mime, url: fileUrl(trip, t.id),
  }] : []);
  const index = files.findIndex(f => f.id === selected);
  return index < 0 ? null : <DocumentViewer documents={files} initialIndex={index} onClose={onClose} />;
}

// Fetch on tap so Journey never carries private file or issuer URLs.
export function ActivityTickets({ idea, trip, user, onClose }: {
  idea: Idea; trip: string; user: string; onClose: () => void;
}) {
  const [rows, setRows] = useState<WalletTicket[]>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    readTickets(trip, user, controller.signal).then(({ tickets }) => {
      if (!controller.signal.aborted) setRows(tickets.filter(t => t.ideaId === idea.id));
    }).catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t load tickets. Check your connection or open Offline essentials.");
    });
    return () => controller.abort();
  }, [trip, user, idea.id]);
  if (rows?.length && rows.every(t => t.mime)) {
    return <TicketFiles trip={trip} tickets={rows} selected={rows[0].id} onClose={onClose} />;
  }
  return <ModalSheet open title={idea.title} onClose={onClose}>
    {error || (!rows ? "Opening tickets…" : !rows.length ? "No tickets available." : rows.map(t =>
      t.url ? <a key={t.id} className="journey-action flex-wrap" target="_blank" rel="noopener noreferrer" href={t.url}>
        {t.name} · {new URL(t.url).hostname} ↗
      </a> : <button key={t.id} className="journey-action" onClick={() => setSelected(t.id)}>{t.name}</button>))}
    {rows && selected && <TicketFiles trip={trip} tickets={rows} selected={selected} onClose={() => setSelected("")} />}
  </ModalSheet>;
}
