import { json, withTrip } from "@/lib/http";
import { listExpenses } from "@/lib/expenses";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json({ expenses: await listExpenses() }));
}
