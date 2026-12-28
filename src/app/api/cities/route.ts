import { cityCreateSchema } from "@/lib/contract";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { createCity, getTrip } from "@/lib/plan";
import { locateCity } from "@/lib/weather/geocode";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    const parsed = cityCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const input = parsed.data;
    if (input.latitude == null || input.longitude == null) {
      const found = await locateCity(input.name, fetch, (await getTrip()).destinationCountry);
      if (found) {
        input.countryCode = found.countryCode;
        input.latitude = found.latitude;
        input.longitude = found.longitude;
        input.region ||= found.region;
        input.timeZone ||= found.timeZone;
      }
    }
    const { value, changeId } = await createCity(input, { name: session.member?.name ?? null, via: "app" });
    return json({ city: value, changeId });
  });
}
