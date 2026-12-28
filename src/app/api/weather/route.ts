import { z } from "zod";
import { MAX_MONTHS, MAX_STOPS } from "@/lib/weather/limits";
import { error, json, readJson, withTrip } from "@/lib/http";
import { getTripWeather } from "@/lib/weather/get-weather";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json(await getTripWeather()));
}

// Only trip-owned saved places. Never take coordinates, dates or names from a Journey client.
const batch = z.array(z.object({
  id: z.string().min(1).max(128),
  months: z.array(z.number().int().min(1).max(12)).max(MAX_MONTHS),
}).strict()).min(1).max(MAX_STOPS);

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = batch.safeParse(await readJson(request, 4096));
    if (!parsed.success) return error("Choose saved cities and valid months", 400);
    const stops = new Map(parsed.data.map(({id, months}) => [id, [...new Set(months)]]));
    return json(await getTripWeather(fetch, undefined, stops));
  });
}
