import { json, withTrip } from "@/lib/http";
import { getTripWeather } from "@/lib/weather/get-weather";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json(await getTripWeather()));
}
