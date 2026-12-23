import { json, withSession } from "@/lib/http";
import { getTripWeather } from "@/lib/weather/get-weather";

export async function GET(request: Request) {
  return withSession(request, {}, async () => json(await getTripWeather()));
}
