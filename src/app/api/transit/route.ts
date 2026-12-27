import { z } from "zod";
import { error, json, readJson, withTrip } from "@/lib/http";
import { currentTransfer } from "@/lib/transit-store";
import { japanInstant, timetableSchema } from "@/lib/japan-transit";
import { lookupSchedule, reserveLookup, timetableBudget } from "@/lib/ekispert";
import { addDays } from "@/lib/dates";

const body = z.object({ key: z.string().min(1).max(16000), query: timetableSchema }).strict();

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const input = body.safeParse(await readJson(request, 20000));
    if (!input.success) return error("Select two different stations and a valid time.", 400);
    const budget = timetableBudget();
    if (!budget) return error("Timetable lookup is off. Check Maps.", 503);
    const leg = await currentTransfer(input.data.key);
    if (!leg) return error("The journey changed. Refresh before searching.", 409);
    const { query } = input.data;
    if (!leg.japan || query.date < addDays(leg.date, -1) || query.date > addDays(leg.date, Number(leg.tomorrow)) ||
        japanInstant(query.date, query.time) < Date.now()) return error("Choose an upcoming time for this stop in Japan.", 400);
    if (!await reserveLookup(budget)) return error("Daily timetable limit reached. Check Maps.", 429);
    try {
      const result = await lookupSchedule(query);
      if (result) return json(result);
      return error("No matching scheduled train found. Check Maps or the operator.", 404);
    } catch {
      return error("Timetable unavailable. Check Maps or the operator.", 503);
    }
  });
}
