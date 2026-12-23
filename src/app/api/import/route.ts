import { previewImport } from "@/lib/import-plan";
import { error, json, withSession } from "@/lib/http";
import { assertImage } from "@/lib/photos";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const text = String(form.get("text") ?? "").trim().slice(0, 4000);
    const file = form.get("image");
    let imageDataUrl: string | null = null;
    if (file instanceof File && file.size > 0) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const mime = assertImage(bytes);
      imageDataUrl = `data:${mime};base64,${bytes.toString("base64")}`;
    }
    if (!text && !imageDataUrl) return error("Paste a confirmation or add a screenshot", 400);
    return json(await previewImport({ text, imageDataUrl, sessionHash: session.tokenHash }));
  });
}
