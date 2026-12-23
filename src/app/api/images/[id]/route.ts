import { error, withSession } from "@/lib/http";
import { getImage } from "@/lib/store";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, {}, async () => {
    const { id } = await ctx.params;
    const image = await getImage(id);
    if (!image) return error("Image not found", 404);
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.mime,
        "cache-control": "private, max-age=3600",
      },
    });
  });
}
