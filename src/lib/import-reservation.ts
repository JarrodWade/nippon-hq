import type { Actor } from "./changes";
import type { City, ImportItem, Member, ReservationInput } from "./contract";
import { updateFlight } from "./flights";
import { bookingRiders, passengerIds, proposalService, repeatedTicket, reviewParticipants, savedService, serviceMatch, type BookingRow } from "./import-booking";
import { updateIdea, updateStay } from "./plan";
import { updateTrain } from "./trains";
import { currentUser } from "./trip-context";

function invalid(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

export function reviewedBooking(raw: ImportItem, members: Member[]) {
  const item = reviewParticipants(raw, members);
  const participantIds = item.participantIds;
  const ids = participantIds === null ? members.map(m => m.id) : participantIds;
  if (!ids?.length || new Set(ids).size !== ids.length || ids.some(id => !members.some(m => m.id === id))) {
    invalid("Choose the travelers for this booking from the current trip.");
  }
  const ticket = item.reservation;
  // Imports can only add a new ticket. Manage existing tickets, permissions and
  // private attachments separately. Never accept storage IDs supplied by a model/client.
  if (ticket && (ticket.id || ticket.revision || ticket.documents?.length || ticket.grantIds?.length ||
      ticket.holderIds?.length || new Set(ticket.riders.map(r => r.memberId)).size !== ticket.riders.length ||
      ticket.riders.some(r => !ids.includes(r.memberId)))) {
    invalid("Check the passengers. Manage ticket access separately after saving.");
  }
  const riders = ticket?.riders.length ? ticket.riders : bookingRiders(item, members);
  const leftovers = [
    item.seat && !riders.some(r => r.seat === item.seat) && "Seat " + item.seat,
    item.car && !riders.some(r => r.car === item.car) && "Car " + item.car,
  ].filter(Boolean).join(" · ");
  const notes = [ticket?.notes ?? item.notes, leftovers].filter(Boolean).join("\n");
  const reservation: ReservationInput = {
    riders, confirmation: ticket?.confirmation ?? item.confirmation ?? "",
    confirmationUrl: ticket?.confirmationUrl ?? item.url ?? null, notes,
  };
  return { participantIds: participantIds ?? null, reservation };
}

type Draft = ReturnType<typeof reviewedBooking>;

// Run inside groupPlanChanges. Read from, and refresh, the same scoped row set
// so two confirmations in one review behave like two serial imports.
export async function saveBooking<T extends BookingRow>(
  rows: T[], item: ImportItem, draft: Draft, cities: City[], members: Member[], actor: Actor,
  create: () => Promise<T>, exactInBatch: Map<string, string>,
) {
  const proposal = proposalService(item);
  const matches = rows.map(row => ({ row, match: serviceMatch(proposal, savedService(row, cities)) }))
    .filter(result => result.match);
  const strong = matches.filter(m => m.match === "same");
  const fingerprint = JSON.stringify([proposal, draft, item.sourceDocumentId, item.attachmentDocumentId]);
  const priorId = exactInBatch.get(fingerprint);
  let existing: T | undefined;
  if (item.targetId && item.targetId !== "new") {
    existing = matches.find(m => m.row.id === item.targetId)?.row;
    if (!existing) invalid("This service changed. Reopen review and check the dates and route.", 409);
  } else if (item.targetId !== "new") {
    existing = rows.find(r => r.id === priorId);
    if (!existing && strong.length > 1) invalid("Several services match. Choose one in review.", 409);
    existing ??= strong[0]?.row;
  }
  let saved: BookingRow;
  const booker = currentUser().id;
  const repeat = repeatedTicket(existing?.reservations, draft.reservation, booker);
  if (!existing) {
    saved = await create();
    rows.push(saved as T);
  } else {
    const old = existing.participantIds === undefined && "travelers" in existing && existing.travelers && !/^everyone$/i.test(existing.travelers)
      ? passengerIds(existing.travelers, members) : existing.participantIds ?? null;
    if (old && !old.length) invalid("Resolve the existing travelers before linking, or save separately.", 409);
    const merged = old === null || draft.participantIds === null ? null : [...new Set([...old, ...draft.participantIds])];
    const changed = merged === null ? old !== null : merged.length !== old?.length;
    const booked = item.kind === "hotel" && "proposedStay" in existing && existing.proposedStay &&
      (item.proposedStay === false || (item.proposedStay === undefined && !!draft.reservation.confirmation?.trim()));
    const patch = {
      ...(booked && { proposedStay: false }),
      ...(changed && { participantIds: merged }),
      ...(!repeat && { reservation: draft.reservation }),
    };
    if (!changed && !booked && repeat) saved = existing;
    else {
      const result = item.kind === "flight" ? await updateFlight(existing.id, patch, actor)
        : item.kind === "train" ? await updateTrain(existing.id, patch, actor)
        : item.kind === "hotel" ? await updateStay(existing.id, patch, actor)
        : await updateIdea(existing.id, patch, actor);
      if (!result) invalid("The booking changed. Reopen review.", 409);
      saved = result.value;
      rows[rows.indexOf(existing)] = saved as T;
    }
  }
  exactInBatch.set(fingerprint, saved.id);
  const reservationId = repeat?.id ?? saved.reservations?.find(r =>
    r.bookerId === booker && r.canManage && !existing?.reservations?.some(before => before.id === r.id))?.id;
  if (!reservationId) invalid("Could not verify the saved reservation. No plans were added. Reopen review.", 409);
  return { id: saved.id, reservationId, reused: !!existing };
}
