import { z } from "zod";
import { discardExpense } from "@/lib/expenses";
import { error, json, readJson, withTrip } from "@/lib/http";

const discard = z.object({ expectedRevision: z.string().min(1) });

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    const { id } = await ctx.params;
    const parsed = discard.safeParse(request.body ? await readJson(request) : {});
    if (!parsed.success) return error("Refresh the draft before discarding.", 409);
    const expense = await discardExpense(id, session.member?.name ?? null, parsed.data.expectedRevision);
    return expense ? json({ expense }) : error("Expense not found", 404);
  });
}
