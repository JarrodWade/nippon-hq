import { previewRestore, restoreTo } from "@/lib/changes";
import { restoreBodySchema, restorePointSchema } from "@/lib/contract";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const raw = new URL(request.url).searchParams.get("to");
    const parsed = restorePointSchema.safeParse({ to: raw === null ? NaN : Number(raw) });
    if (!parsed.success) return error("Invalid restore point", 400);
    return json({ preview: await previewRestore(parsed.data.to) });
  });
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    const parsed = restoreBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid restore point", 400);
    return json({ changeId: await restoreTo(parsed.data.to, session.member?.name ?? null, parsed.data.revision) });
  });
}
