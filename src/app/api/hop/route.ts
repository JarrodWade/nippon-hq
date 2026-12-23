import { z } from "zod";
import { hopBetween } from "@/lib/hop";
import { error, json, withSession } from "@/lib/http";

const querySchema = z.object({
  from: z.string().trim().min(1).max(160),
  to: z.string().trim().min(1).max(160),
});

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
    });
    if (!parsed.success) return error("Two places are required", 400);
    return json(await hopBetween(parsed.data.from, parsed.data.to));
  });
}
