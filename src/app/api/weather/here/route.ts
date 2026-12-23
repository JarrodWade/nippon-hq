import { coordinatesSchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { getWeatherHere } from "@/lib/weather/get-weather";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async () => {
    const parsed = coordinatesSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Send a valid latitude and longitude", 400);
    const here = await getWeatherHere(parsed.data);
    return json({ here });
  });
}
