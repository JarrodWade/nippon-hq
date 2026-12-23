import { confirmExpense, getExpense } from "@/lib/expenses";
import { error, json, withSession } from "@/lib/http";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const before = await getExpense(id);
    if (!before) return error("Expense not found", 404);
    const expense = await confirmExpense(id, session.member?.name ?? null, session.member?.id ?? null);
    if (!expense) return error("Expense not found", 404);
    return json({ expense });
  });
}
