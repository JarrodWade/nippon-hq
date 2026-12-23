import { setSessionMember } from "@/lib/auth";
import { meBodySchema } from "@/lib/contract";
import { error, json, readJson, withSession } from "@/lib/http";
import { sql } from "@/lib/db";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    const parsed = meBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Pick a name", 400);
    const rows = await sql<{ id: string; name: string }>("select id, name from members where id = $1", [
      parsed.data.memberId,
    ]);
    if (!rows[0]) return error("Unknown member", 404);
    await setSessionMember(session.tokenHash, rows[0].id);
    return json({ me: rows[0] });
  });
}
