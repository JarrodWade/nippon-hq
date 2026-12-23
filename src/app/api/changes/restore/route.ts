import { previewRestore, restoreTo } from "@/lib/changes";
import { restoreBodySchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const raw = new URL(request.url).searchParams.get("to");
    const parsed = restoreBodySchema.safeParse({ to: raw === null ? NaN : Number(raw) });
    if (!parsed.success) return error("Invalid restore point", 400);
    return json({ preview: await previewRestore(parsed.data.to) });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = restoreBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid restore point", 400);
    return json({ changeId: await restoreTo(parsed.data.to, session.member?.name ?? null) });
  });
}
