import { IMPORT_FILE_MAX } from "@/lib/import-itinerary";
import { transaction } from "@/lib/db";
import { previewImport } from "@/lib/import-plan";
import type { TripFolderDocument } from "@/lib/contract";
import { categoryForImportItems } from "@/lib/document-category";
import { error, json, withTrip } from "@/lib/http";
import { extractPdfText } from "@/lib/pdf-text";
import { assertDocument, assertImage } from "@/lib/photos";
import { addTripEmail, addTripFile, sourceDocumentsForImport } from "@/lib/trip-documents";
import { IMPORT_RAW_TEXT_MAX, readWhatsAppExportFile } from "@/lib/whatsapp-export";

type PendingFile = {
  bytes: Buffer;
  mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  name: string;
};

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
      if (files.length > IMPORT_FILE_MAX) break;
    }
  }
  return files;
}

function documentIds(form: FormData): string[] {
  return form
    .getAll("documentId")
    .map((value) => String(value).trim())
    .filter(Boolean);
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    let text = String(form.get("text") ?? "").trim().slice(0, IMPORT_RAW_TEXT_MAX);
    let filename = "";
    const exportFile = form.get("export");
    const exporting = exportFile instanceof File && exportFile.size > 0;
    if (exporting) {
      const extracted = readWhatsAppExportFile(Buffer.from(await exportFile.arrayBuffer()), exportFile.name);
      text = extracted.text;
      filename = extracted.filename;
    }
    const imageDataUrls: string[] = [];
    const folderDocuments: TripFolderDocument[] = [];
    const pendingFiles: PendingFile[] = [];
    const pdfTexts: string[] = [];
    const existingIds = documentIds(form);
    const files = importFiles(form);
    if (files.length > IMPORT_FILE_MAX || existingIds.length > IMPORT_FILE_MAX) {
      return error(`Review up to ${IMPORT_FILE_MAX} documents at a time`, 400);
    }
    const reviewingExisting = existingIds.length > 0;

    if (reviewingExisting) {
      const fromFolder = await sourceDocumentsForImport(existingIds);
      if (fromFolder.folderDocuments.length !== existingIds.length) return error("Document not found", 404);
      folderDocuments.push(...fromFolder.folderDocuments);
      imageDataUrls.push(...fromFolder.imageDataUrls);
      pdfTexts.push(...fromFolder.pdfTexts);
      const extraText = [...fromFolder.emailTexts, ...pdfTexts].filter(Boolean).join("\n\n");
      if (extraText) text = [text, extraText].filter(Boolean).join("\n\n").slice(0, IMPORT_RAW_TEXT_MAX);
    } else {
      for (const file of files) {
        const bytes = Buffer.from(await file.arrayBuffer());
        const mime = assertDocument(bytes);
        const name = file.name?.trim() || (mime === "application/pdf" ? "Document.pdf" : "Photo");
        pendingFiles.push({ bytes, mime, name });
        if (mime === "application/pdf") {
          const extracted = extractPdfText(bytes);
          if (extracted) pdfTexts.push(extracted);
        } else {
          assertImage(bytes);
          imageDataUrls.push(`data:${mime};base64,${bytes.toString("base64")}`);
        }
      }
      if (pdfTexts.length > 0) {
        text = [text, ...pdfTexts].filter(Boolean).join("\n\n").slice(0, IMPORT_RAW_TEXT_MAX);
      }
    }

    if (!text && imageDataUrls.length === 0) {
      if (pendingFiles.some((file) => file.mime === "application/pdf") || folderDocuments.some((doc) => doc.mime === "application/pdf")) {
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
    const category = categoryForImportItems(preview.items);
    if (reviewingExisting) {
      // Waiting documents must remain untouched until the review is confirmed.
      return json({ ...preview, documents: folderDocuments.map(doc => ({ ...doc, category: category ?? doc.category })) });
    }
    await transaction(async () => {
      for (const file of pendingFiles) {
        folderDocuments.push(await addTripFile({ ...file, status: "kept", category }));
      }
      if (pendingFiles.length === 0 && text) {
        folderDocuments.push(
          await addTripEmail({
            text,
            filename: filename || undefined,
            name: exporting ? filename || "WhatsApp export" : undefined,
            status: "kept",
            category,
          }),
        );
      }
    });
    return json({ ...preview, documents: folderDocuments });
  });
}
