import { previewImport } from "@/lib/import-plan";
import type { TripDocument } from "@/lib/contract";
import { error, json, withTrip } from "@/lib/http";
import { extractPdfText } from "@/lib/pdf-text";
import { assertDocument, assertImage } from "@/lib/photos";
import { saveImage } from "@/lib/store";
import { sourceDocumentsForImport } from "@/lib/trip-documents";
import { IMPORT_RAW_TEXT_MAX, readWhatsAppExportFile } from "@/lib/whatsapp-export";

const IMPORT_FILE_MAX = 8;

function importFiles(form: FormData): File[] {
  const files: File[] = [];
  for (const [key, value] of form.entries()) {
    if (key === "export" || key === "documentId") continue;
    if (!(value instanceof File) || value.size === 0) continue;
    const name = value.name.toLowerCase();
    if (
      value.type.startsWith("image/") ||
      value.type === "application/pdf" ||
      /\.(jpe?g|png|webp|pdf)$/i.test(name)
    ) {
      files.push(value);
      if (files.length >= IMPORT_FILE_MAX) break;
    }
  }
  return files;
}

function documentIds(form: FormData): string[] {
  return form
    .getAll("documentId")
    .map((value) => String(value).trim())
    .filter(Boolean)
    .slice(0, IMPORT_FILE_MAX);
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
    const documents: TripDocument[] = [];
    const pdfTexts: string[] = [];
    for (const file of importFiles(form)) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const mime = assertDocument(bytes);
      const name = file.name?.trim() || (mime === "application/pdf" ? "Document.pdf" : "Photo");
      const id = await saveImage(mime, bytes, name);
      documents.push({ id, name, mime });
      if (mime === "application/pdf") {
        const extracted = extractPdfText(bytes);
        if (extracted) pdfTexts.push(extracted);
      } else {
        assertImage(bytes);
        imageDataUrls.push(`data:${mime};base64,${bytes.toString("base64")}`);
      }
    }
    const fromFolder = await sourceDocumentsForImport(documentIds(form));
    documents.push(...fromFolder.documents);
    imageDataUrls.push(...fromFolder.imageDataUrls);
    pdfTexts.push(...fromFolder.pdfTexts);
    const extraText = [...fromFolder.emailTexts, ...pdfTexts].filter(Boolean).join("\n\n");
    if (extraText) text = [text, extraText].filter(Boolean).join("\n\n").slice(0, IMPORT_RAW_TEXT_MAX);
    if (!text && imageDataUrls.length === 0) {
      if (documents.some((doc) => doc.mime === "application/pdf")) {
        return error("Could not read that PDF. Paste the confirmation text, or leave the file in Documents.", 400);
      }
      return error("Paste a confirmation, add a WhatsApp export, add a PDF, or add a screenshot", 400);
    }
    const preview = await previewImport({
      text,
      imageDataUrls,
      sessionHash: session.tokenHash,
      userId: session.member.id,
      filename,
    });
    return json({ ...preview, documents });
  });
}
