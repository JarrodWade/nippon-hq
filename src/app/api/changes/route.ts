import { listChanges } from "@/lib/changes";
import { json, withSession } from "@/lib/http";

function whole(value: string | null): number | null {
  const n = Number(value);
  return value && Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const query = new URL(request.url).searchParams;
    return json(await listChanges({ before: whole(query.get("before")), limit: whole(query.get("limit")) ?? undefined }));
  });
}
