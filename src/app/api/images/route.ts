import { audit } from "@/lib/document-audit";
import { transaction } from "@/lib/db";
import { error, json, withTrip } from "@/lib/http";
import { assertDocument } from "@/lib/photos";
import { saveImage } from "@/lib/store";

function filesFrom(form: FormData): File[] {
  const files: File[] = [];
  for (const [, value] of form.entries()) {
    if (value instanceof File && value.size > 0) files.push(value);
  }
  return files;
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const files = filesFrom(form);
    if (files.length === 0) return error("Photo is required", 400);
    if (files.length > 12) return error("Add up to 12 files at a time", 400);
    const saved: { id: string; name: string; mime: string }[] = [];
    for (const file of files) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const mime = assertDocument(bytes);
      const name = file.name?.trim() || (mime === "application/pdf" ? "Document.pdf" : "Photo");
      const id = await transaction(async () => {
        const fileId = await saveImage(mime, bytes, name);
        await audit(null, "uploaded", { traceId: fileId, fileId, source: "file" });
        return fileId;
      });
      saved.push({ id, name, mime });
    }
    const first = saved[0]!;
    return json({ id: first.id, name: first.name, mime: first.mime, files: saved });
  });
}
