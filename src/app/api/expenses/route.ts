import type { Expense, ExpensePayload } from "@/lib/contract";
import { sql } from "@/lib/db";
import { json, withSession } from "@/lib/http";

type ExpenseRow = {
  id: string;
  status: Expense["status"];
  payload: ExpensePayload | string;
  error: string | null;
};

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const rows = await sql<ExpenseRow>(
      "select id, status, payload, error from expenses order by created_at desc, id desc",
    );
    const expenses: Expense[] = rows.map((row) => ({
      id: row.id,
      status: row.status,
      payload: typeof row.payload === "string" ? (JSON.parse(row.payload) as ExpensePayload) : row.payload,
      error: row.error,
    }));
    return json({ expenses });
  });
}
