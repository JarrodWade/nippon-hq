import type { Reservation, TripDocument } from "./contract";

// Use the server's explicit permission, never a roster or seat as evidence.
type Booking = { id: string; documents: TripDocument[]; reservations?: Reservation[] };

export function visibleTickets(row: Booking) {
  return row.reservations?.filter(r => r.canView === true) ?? [];
}

// Imported originals stay in Documents. Only explicit ticket attachments
// belong on booking cards. Offline file selection keeps its existing scope.
export function ticketDocuments(row: Booking) {
  const tickets = visibleTickets(row).flatMap(r => r.documents ?? []).filter(doc => !doc.original);
  return [...new Map(tickets.map(doc => [doc.id, doc])).values()];
}

export function bookingDocuments(row: Booking) {
  const files = visibleTickets(row).flatMap(r => [...(r.documents ?? []), ...(r.canManage ? r.originals ?? [] : [])]);
  return [...new Map(files.map(doc => [doc.id, doc])).values()];
}

export function myAssignments(row: Booking, memberId?: string) {
  if (!memberId) return "";
  return (row.reservations ?? []).flatMap(ticket => ticket.riders)
    .filter(rider => rider.memberId === memberId)
    .map(({ car, seat, room }) => [car && "Car " + car, seat && "Seat " + seat, room && "Room " + room]
      .filter(Boolean).join(" · ")).filter(Boolean).join(" / ");
}
