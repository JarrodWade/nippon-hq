import { z } from "zod";
import { confirmExpense } from "@/lib/expenses";
import { error, json, readJson, withTrip } from "@/lib/http";

const confirmation = z.object({ sendToTracker: z.boolean().default(false), expectedNote: z.string().optional(), expectedRevision: z.string().optional() });

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async () => {
    const { id } = await ctx.params;
    // Older clients disclosed a local-only save and submitted an empty POST.
    const parsed = confirmation.safeParse(request.body ? await readJson(request, 32_000) : {});
    if (!parsed.success) return error("Check the expense details", 400);
    const expense = await confirmExpense(id, { send: parsed.data.sendToTracker, expectedNote: parsed.data.expectedNote, expectedRevision: parsed.data.expectedRevision });
    return expense ? json({ expense }) : error("Expense not found", 404);
  });
}
