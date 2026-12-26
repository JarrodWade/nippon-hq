import { z } from "zod";
import { confirmExpense } from "@/lib/expenses";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async () => {
    const { id } = await ctx.params;
    const parsed = z.object({ expectedNote: z.string().min(1).max(4000) }).safeParse(await readJson(request, 32_000));
    if (!parsed.success) return error("Review the tracker note first", 400);
    const expense = await confirmExpense(id, { send: true, retry: true, expectedNote: parsed.data.expectedNote });
    return expense ? json({ expense }) : error("Expense not found", 404);
  });
}
