import { trainCreateSchema } from "@/lib/contract";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { createTrain } from "@/lib/trains";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    const parsed = trainCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return error(issue(parsed.error), 400);
    const { value, changeId } = await createTrain(parsed.data, { name: session.member?.name ?? null, via: "app" });
    return json({ train: value, changeId });
  });
}
