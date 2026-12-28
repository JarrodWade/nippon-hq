import { json, withTrip } from "@/lib/http";
import { getVisitJapanPass } from "@/lib/visit-japan";
import { currentUser, currentTripId } from "@/lib/trip-context";
import { listMembers } from "@/lib/store";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { listTripDocuments } from "@/lib/trip-documents";
import { essentials } from "@/lib/offline";

export function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const user = currentUser().id;
    const access = { user, trip: currentTripId(), pass: await getVisitJapanPass() };
    if (!new URL(request.url).searchParams.has("prepare")) return json(access);
    return json({
      ...access,
      ...essentials({
        trip: await getTrip(),
        cities: await listCities(),
        ideas: await listIdeas(user),
        stays: await listStays(),
        flights: await listFlights(),
        trains: await listTrains(),
        documents: await listTripDocuments(),
      }, { me: currentUser(), members: await listMembers() }),
    });
  });
}
