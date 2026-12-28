import type { Reservation, TripDocument } from "./contract";

// Use the server's explicit permission, never a roster or seat as evidence.
type Booking = { id: string; documents: TripDocument[]; reservations?: Reservation[] };

export function visibleTickets(row: Booking) {
  return row.reservations?.filter(r => r.canView === true) ?? [];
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
