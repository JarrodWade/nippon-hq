import { z } from "zod";
import { getExpense, patchExpense } from "@/lib/expenses";
import { error, json, readJson, withTrip } from "@/lib/http";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, {}, async () => {
    const { id } = await ctx.params;
    const expense = await getExpense(id);
    if (!expense) return error("Expense not found", 404);
    return json({ expense });
  });
}

const draftEdit = z.object({
  expectedRevision: z.string().min(1),
  payload: z.record(z.string(), z.unknown()), // Validated against the locked draft currency.
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = draftEdit.safeParse(await readJson(request));
    if (!parsed.success) return error("Invalid expense", 400);
    if (/vpt_/i.test(JSON.stringify(parsed.data))) return error("Use Expenses → Connect for tracker tokens.", 400);
    const expense = await patchExpense(id, parsed.data.payload, session.member?.name ?? null, parsed.data.expectedRevision);
    if (!expense) return error("Expense not found", 404);
    if (expense.status !== "draft") return error("Only a draft can be edited", 409);
    return json({ expense });
  });
}
