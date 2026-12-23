import { previewImport } from "@/lib/import-plan";
import { error, json, withTrip } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import { IMPORT_RAW_TEXT_MAX, readWhatsAppExportFile } from "@/lib/whatsapp-export";

const IMPORT_IMAGE_MAX = 8;

function importImages(form: FormData): File[] {
  const files: File[] = [];
  for (const [key, value] of form.entries()) {
    if (key === "export") continue;
    if (value instanceof File && value.size > 0 && (value.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(value.name))) {
      files.push(value);
    }
  }
  return files.slice(0, IMPORT_IMAGE_MAX);
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    let text = String(form.get("text") ?? "").trim().slice(0, IMPORT_RAW_TEXT_MAX);
    let filename = "";
    const exportFile = form.get("export");
    if (exportFile instanceof File && exportFile.size > 0) {
      const extracted = readWhatsAppExportFile(Buffer.from(await exportFile.arrayBuffer()), exportFile.name);
      text = extracted.text;
      filename = extracted.filename;
    }
    const imageDataUrls: string[] = [];
    for (const file of importImages(form)) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const mime = assertImage(bytes);
      imageDataUrls.push(`data:${mime};base64,${bytes.toString("base64")}`);
    }
    if (!text && imageDataUrls.length === 0) {
      return error("Paste a confirmation, add a WhatsApp export, or add a screenshot", 400);
    }
    return json(await previewImport({ text, imageDataUrls, sessionHash: session.tokenHash, filename }));
  });
}
