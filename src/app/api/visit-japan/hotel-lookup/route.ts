import { error, json, withTrip } from "@/lib/http";
import { lookupVisitJapanHotel } from "@/lib/visit-japan-hotel";

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
    const url = new URL(request.url);
    const name = url.searchParams.get("name")?.trim() ?? "";
    if (!name || name.length > 160) {
      return error("Hotel name is required", 400);
    }
    const city = url.searchParams.get("city")?.trim().slice(0, 80) || null;
    const cityId = url.searchParams.get("cityId")?.trim().slice(0, 80) || null;

    const result = await lookupVisitJapanHotel({ name, city, cityId }, session.member?.id);
    return json(result, 200, {
      "cache-control": result.source ? "private, max-age=86400" : "private, no-store",
    });
  });
}
