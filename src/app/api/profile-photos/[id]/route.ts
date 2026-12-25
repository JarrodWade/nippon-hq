import { requireSession } from "@/lib/auth";
import { error, handleError } from "@/lib/http";
import { canSeeProfilePhoto, getProfilePhoto } from "@/lib/profile";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession(request);
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    if (!(await canSeeProfilePhoto(session.member.id, id))) return error("Photo not found", 404);
    const photo = await getProfilePhoto(id);
    if (!photo) return error("Photo not found", 404);
    return new Response(new Uint8Array(photo.bytes), {
      headers: {
        "content-type": photo.mime,
        "cache-control": "private, no-store",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
