import { error, withSession } from "@/lib/http";
import { getImage, imageVisibleTo } from "@/lib/store";
import { getTripMembership } from "@/lib/trips";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const image = await getImage(id);
    if (!image) return error("Image not found", 404);
    const owner = request.headers.get("x-offline-owner");
    if (owner && (owner !== session.member.id || image.tripId !== request.headers.get("x-nippon-trip"))) {
      return error("Image not found", 404);
    }
    const membership = await getTripMembership(image.tripId, session.member.id);
    if (!membership) return error("Image not found", 404);
    if (!(await imageVisibleTo(id, image.tripId, session.member.id))) return error("Image not found", 404);
    const filename = image.filename?.replace(/[\u0000-\u001f\u007f]/g, "").toWellFormed()
      || (image.mime === "application/pdf" ? "document.pdf" : "photo");
    const asciiFilename = filename.replace(/[^\u0020-\u007e]|["\\]/g, "_");
    const utf8Filename = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
    const download = new URL(request.url).searchParams.get("download") === "1";
    const disposition = download ? "attachment" : "inline";
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.mime,
        "content-disposition": `${disposition}; filename="${asciiFilename}"; filename*=UTF-8''${utf8Filename}`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      },
    });
  });
}
