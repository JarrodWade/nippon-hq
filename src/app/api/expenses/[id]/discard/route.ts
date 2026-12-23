import { discardExpense, getExpense } from "@/lib/expenses";
import { error, json, withTrip } from "@/lib/http";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const before = await getExpense(id);
    if (!before) return error("Expense not found", 404);
    const expense = await discardExpense(id, session.member?.name ?? null);
    return json({ expense });
  });
}
