import { json, withTrip } from "@/lib/http";
import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { getTrip, listCities, listIdeas, listStays } from "@/lib/plan";
import { buildJourney } from "@/lib/journey";
import { journeyToday, tripPreview } from "@/lib/journey-today";

// Read-only. Avoid bootstrap's mail processing and private document payloads.
export async function GET(request: Request) {
  return withTrip(request, {}, async session => {
    const zone = request.headers.get("x-time-zone") ?? "UTC";
    const [trip, cities, stays, ideas, flights, trains] = await Promise.all([
      getTrip(), listCities(), listStays(), listIdeas(session.member!.id), listFlights(), listTrains(),
    ]);
    const { days } = buildJourney({ trip, cities, stays, ideas, flights, trains });
    return json(tripPreview(journeyToday(days, cities, new Date(), zone)));
  });
}
