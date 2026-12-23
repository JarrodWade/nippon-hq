import { json, withSession } from "@/lib/http";
import { listExpenses } from "@/lib/expenses";

export async function GET(request: Request) {
  return withSession(request, {}, async () => json({ expenses: await listExpenses() }));
}
