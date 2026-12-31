import { sha256 } from "@/lib/auth";
import { visibleTickets } from "@/lib/journey-reservations";
import { personalSchedule } from "@/lib/journey";
import { json, withTrip } from "@/lib/http";
import { getVisitJapanPass } from "@/lib/visit-japan";
import { currentUser, currentTripId } from "@/lib/trip-context";
import { listMembers } from "@/lib/store";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { listTripDocuments } from "@/lib/trip-documents";
import { essentials, offlineChoices } from "@/lib/offline";
import { listWalletTickets } from "@/lib/wallet-tickets";

export function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const user = currentUser().id;
    const access = { user, trip: currentTripId(), pass: await getVisitJapanPass() };
    const [trip, cities, ideas, stays, flights, trains, documents, members, tickets] = await Promise.all([
      getTrip(), listCities(), listIdeas(user), listStays(), listFlights(), listTrains(), listTripDocuments(), listMembers(),
      listWalletTickets(),
    ]);
    const viewer = { me: currentUser(), members };
    const source = personalSchedule({ trip, cities, ideas, stays, flights, trains, documents }, viewer);
    const snapshot = new URL(request.url).searchParams.has("prepare") ? essentials(source, viewer) : null;
    // Reconcile opaque access metadata, never persist file names or booking
    // details outside the encrypted copy. Changes require preparing afresh.
    const rows = [...source.flights, ...source.trains, ...source.stays, ...source.ideas.filter(i => i.category === "travel")];
    const mark = (...parts: string[]) => sha256(JSON.stringify([user, access.trip, ...parts]));
    const printable = tickets.filter(t => t.mime && !t.url);
    const ticketMark = (t: typeof printable[number]) => mark("wallet-ticket", t.id, t.revision);
    const scope = [
      ...rows.map(row => mark("booking", row.id)),
      ...rows.flatMap(row => visibleTickets(row).map(r => mark("ticket", r.id, r.revision))),
      ...(snapshot?.choices ?? offlineChoices(source)).map(file => mark("file", file.id)),
      ...printable.map(ticketMark),
    ];
    if (!snapshot) return json({ ...access, scope });
    // A promoted attachment should appear only once. Keep its original file
    // authorization in scope so existing copies continue to reconcile.
    const promoted = new Set(printable.map(t => t.documentId).filter(Boolean));
    const originals = new Set(documents.filter(d => promoted.has(d.id)).map(d => d.imageId));
    const choices = [
      ...printable.map(ticket => ({
        id: "wallet-ticket:" + ticket.id,
        name: [ticket.date, ticket.name].filter(Boolean).join(" · "),
        scopeKey: ticketMark(ticket),
      })),
      ...snapshot.choices.filter(file => !originals.has(file.id)),
    ];
    return json({ ...access, scope, plan: snapshot.plan, choices });
  });
}
