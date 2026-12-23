import { json, withSession } from "@/lib/http";
import { getWeather } from "@/lib/weather/get-weather";

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const weather = await getWeather();
    return json(weather);
  });
}