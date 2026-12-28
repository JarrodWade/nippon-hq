"use client";

import { useEffect, useState } from "react";
import type { Member, Reservation, ReservationInput } from "@/lib/contract";
import { assignedNames, wholeGroup } from "@/lib/flight-people";
import { safeHttpUrl } from "./safe-url";
import { useTrip } from "./TripProvider";

export type BookingKind = "flight" | "stay" | "train" | "travel";
export type Schedule = {
  id: string;
  participantIds?: string[] | null;
  travelers?: string;
  reservations?: Reservation[];
  canDelete?: boolean;
};

export function scheduleIds(item: Schedule, members: Member[]) {
  if (item.participantIds !== undefined) return item.participantIds;
  if (!item.travelers || wholeGroup(item.travelers)) return null;
  const names = assignedNames(item.travelers, members);
  const matched = members.filter(m => names.includes(m.name));
  return matched.length === names.length ? matched.map(m => m.id) : [];
}

export function riderName(id: string, members: Member[]) {
  return members.find(m => m.id === id)?.name || "Former member";
}

// Whitelist writable fields. Never seed a new ticket from the compatibility
// projection of a different passenger's reservation.
export function reservationDraft(r: Reservation): ReservationInput {
  return {
    id: r.id, revision: r.revision, riders: r.riders,
    confirmation: r.confirmation, confirmationUrl: r.confirmationUrl,
    notes: r.notes, documents: r.documents?.filter(d => !d.original), holderIds: r.holderIds, grantIds: r.grantIds,
  };
}

export function useBooking(kind: BookingKind, open: boolean, item?: Schedule | null) {
  const { bootstrap } = useTrip();
  const meId = bootstrap?.me?.id;
  const members = bootstrap?.members ?? [];
  const records = kind === "stay" ? bootstrap?.stays : kind === "train" ? bootstrap?.trains :
    kind === "flight" ? bootstrap?.flights : bootstrap?.ideas;
  // Refresh permissions from the live trip, without replacing in-progress edits.
  const current = item && records?.find(candidate => candidate.id === item.id);
  const reservations = current?.reservations ?? [];
  const legacyLinks = current && reservations.some(r => r.canManage && r.canView)
    ? ["url", "ticketUrl", "reservationUrl"].flatMap(key => {
        const url = safeHttpUrl(Reflect.get(current,key));
        return url ? [url] : [];
      }) : [];
  const [selection, setSelection] = useState<string[] | null>();
  const [draft, setDraft] = useState<ReservationInput>();
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [actor, setActor] = useState(meId);
  const [error, setError] = useState("");
  useEffect(() => {
    setSelection(undefined);
    setDraft(undefined);
    setUploading(false);
    setError("");
    setDirty(false);
    setActor(meId);
  }, [open, item?.id, meId]);

  const participants = selection !== undefined ? selection : item ? scheduleIds(item, members) :
    kind === "flight" ? (meId ? [meId] : []) : null;
  const active = draft?.id ? reservations.find(r => r.id === draft.id) : null;
  const stale = actor !== meId || !!(item && !current) ||
    !!(draft?.id && (!active?.canManage || !active.canView || active.revision !== draft.revision));

  function start(reservation?: Reservation) {
    if (reservation && (!reservation.canManage || !reservation.canView || reservation.bookerId !== meId)) return;
    const ids = participants ?? members.map(m => m.id);
    const riders = reservations.length && meId ? [meId] : ids.filter(id => members.some(m => m.id === id));
    setDraft(reservation ? reservationDraft(reservation) : { riders: riders.map(memberId => ({ memberId })) });
    setError("");
    setDirty(false);
  }

  function change(patch: Partial<ReservationInput>) {
    setDraft(old => old && { ...old, ...patch });
    setError("");
    setDirty(true);
  }

  function cancel() {
    if (uploading || (dirty && !window.confirm("Discard your changes to this reservation?"))) return;
    setDraft(undefined);
    setError("");
    setDirty(false);
  }

  // Only send fields that changed. In particular adding a separate ticket must
  // never replace another editor's roster, notes or tickets on the shared leg.
  function payload(fields: Record<string, unknown>) {
    if (stale) throw new Error("This booking changed. Close and reopen it before saving.");
    if (uploading) throw new Error("Wait for the files to finish uploading.");
    const body: Record<string, unknown> = item ? Object.fromEntries(Object.entries(fields)
      .filter(([key, value]) => value !== Reflect.get(item, key))) : fields;
    if (!item || selection !== undefined) {
      if (participants?.length === 0) throw new Error("Choose a traveler or Everyone for the schedule.");
      body.participantIds = participants;
    }
    if (draft && (dirty || !draft.id)) {
      if (!draft.riders.length && (!active || active.riders.length > 0)) throw new Error("Choose who is on the reservation.");
      const link = draft.confirmationUrl?.trim();
      if (link && !safeHttpUrl(link)) throw new Error("Use an http or https reservation link.");
      body.reservation = { ...draft, confirmationUrl: link || null };
    }
    return body;
  }

  const canDelete = !!current && current.canDelete !== false && reservations.every(r => r.canManage);
  function confirmDelete() {
    return canDelete && !draft && !uploading && window.confirm(
      reservations.length ? "Delete this shared plan and its reservations for the whole trip?" :
        "Delete this plan for the whole trip?");
  }

  return { kind, members, meId, legacyLinks, participants, setSelection, item, reservations, draft: stale ? undefined : draft,
    change, start, cancel, payload, uploading, setUploading, stale, dirty, error, setError,
    canDelete, confirmDelete,
    // History restores public plans only. Never promise Undo for a private grant.
    privateEdit: !!draft && (!draft.id || dirty),
    allowClose: () => !dirty || stale || window.confirm("Discard changes to this reservation?") };
}

export type BookingForm = ReturnType<typeof useBooking>;
