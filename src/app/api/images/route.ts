import { error, json, withSession } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import { saveImage } from "@/lib/store";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File) || file.size === 0) return error("Photo is required", 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = assertImage(bytes);
    const id = await saveImage(mime, bytes);
    return json({ id });
  });
}
