import { z } from "zod";
import { cityPhoto } from "@/lib/cities/photo";
import { error, json, withSession } from "@/lib/http";

const nameSchema = z.string().trim().min(1).max(80);

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const url = new URL(request.url);
    const parsed = nameSchema.safeParse(url.searchParams.get("name") ?? "");
    if (!parsed.success) return error("City name is required", 400);
    const photo = await cityPhoto(parsed.data);
    if (!photo) return error("No city photo", 404);
    if (url.searchParams.get("credit") === "1") return json({ credit: photo.credit });
    return new Response(new Uint8Array(photo.bytes), {
      headers: {
        "content-type": photo.mime,
        "cache-control": "private, max-age=86400",
      },
    });
  });
}
