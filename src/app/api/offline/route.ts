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

export function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const user = currentUser().id;
    const access = { user, trip: currentTripId(), pass: await getVisitJapanPass() };
    const [trip, cities, ideas, stays, flights, trains, documents, members] = await Promise.all([
      getTrip(), listCities(), listIdeas(user), listStays(), listFlights(), listTrains(), listTripDocuments(), listMembers(),
    ]);
    const viewer = { me: currentUser(), members };
    const source = personalSchedule({ trip, cities, ideas, stays, flights, trains, documents }, viewer);
    const snapshot = new URL(request.url).searchParams.has("prepare") ? essentials(source, viewer) : null;
    // Reconcile opaque access metadata, never persist file names or booking
    // details outside the encrypted copy. Changes require preparing afresh.
    const rows = [...source.flights, ...source.trains, ...source.stays, ...source.ideas.filter(i => i.category === "travel")];
    const mark = (...parts: string[]) => sha256(JSON.stringify([user, access.trip, ...parts]));
    const scope = [
      ...rows.map(row => mark("booking", row.id)),
      ...rows.flatMap(row => visibleTickets(row).map(r => mark("ticket", r.id, r.revision))),
      ...(snapshot?.choices ?? offlineChoices(source)).map(file => mark("file", file.id)),
    ];
    return json({ ...access, scope, ...snapshot });
  });
}
