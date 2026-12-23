import { sql } from "@/lib/db";
import { withSession } from "@/lib/http";

const TABLES = ["trip", "members", "cities", "stays", "ideas", "flights", "idea_votes", "expenses", "change_sets", "change_rows"];

/** A copy of the plan that lives outside the database. Sessions, unlock attempts, chat and photos stay out of it. */
export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const copy: Record<string, unknown> = { exportedAt: new Date().toISOString() };
    for (const table of TABLES) {
      copy[table] = (await sql<{ row: unknown }>(`select to_jsonb(t) as row from ${table} t order by t.id`)).map((r) => r.row);
    }
    return new Response(JSON.stringify(copy, null, 2), {
      headers: {
        "content-type": "application/json",
        "content-disposition": `attachment; filename="nippon-hq-${new Date().toISOString().slice(0, 10)}.json"`,
        "cache-control": "no-store",
      },
    });
  });
}
