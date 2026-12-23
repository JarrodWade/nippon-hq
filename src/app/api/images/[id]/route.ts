import { error, withSession } from "@/lib/http";
import { getImage, imageVisibleTo } from "@/lib/store";
import { getTripMembership } from "@/lib/trips";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const image = await getImage(id);
    if (!image) return error("Image not found", 404);
    const membership = await getTripMembership(image.tripId, session.member.id);
    if (!membership) return error("Image not found", 404);
    if (!(await imageVisibleTo(id, image.tripId, session.member.id))) return error("Image not found", 404);
    const filename = image.filename?.replace(/["\r\n]/g, "") || (image.mime === "application/pdf" ? "document.pdf" : "photo");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.mime,
        "content-disposition": `inline; filename="${filename}"`,
        "cache-control": "private, max-age=3600",
      },
    });
  });
}
