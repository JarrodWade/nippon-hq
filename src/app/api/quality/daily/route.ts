import { timingSafeEqual } from "node:crypto";
import { runQualityBatch } from "@/lib/quality-batch";

export const maxDuration = 150;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  const headers = { "cache-control": "private, no-store" };
  if (
    !secret ||
    secret.length < 32 ||
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    return new Response(null, { status: 401, headers });
  }
  try {
    const result = await runQualityBatch(new URL(request.url).searchParams.get("probe") === "1");
    return Response.json(result, { headers, status: result.failed ? 502 : 200 });
  } catch {
    return Response.json({ error: "Review unavailable" }, { headers, status: 500 });
  }
}
