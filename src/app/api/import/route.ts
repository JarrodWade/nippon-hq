import { audit, classification } from "@/lib/document-audit";
import { newId } from "@/lib/ids";
import { hasExplicitRailSignal } from "@/lib/train-import";
import type { ImportItem, TripFolderDocument } from "@/lib/contract";
import { transaction } from "@/lib/db";
import { categoryForImportItems } from "@/lib/document-category";
import { extractTripDocuments, scanDocumentSignals, verifyDocumentExtraction } from "@/lib/document-extract";
import { error, json, withTrip } from "@/lib/http";
import { IMPORT_FILE_MAX } from "@/lib/import-itinerary";
import { previewImport } from "@/lib/import-plan";
import { extractPdfTextAsync } from "@/lib/pdf-text";
import { assertDocument, assertImage } from "@/lib/photos";
import { llmConfigured } from "@/lib/store";
import { currentTrip } from "@/lib/trip-context";
import { addTripEmail, addTripFile, getTripDocument } from "@/lib/trip-documents";
import { IMPORT_RAW_TEXT_MAX, readWhatsAppExportFile } from "@/lib/whatsapp-export";

export const maxDuration = 300;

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
    const sources: { text: string; imageDataUrl?: string; scannedPdf?: Buffer }[] = [];
    const existingIds = documentIds(form);
    const files = importFiles(form);
    if (files.length + Number(!!text) > IMPORT_FILE_MAX || existingIds.length > IMPORT_FILE_MAX) {
      return error(`Review up to ${IMPORT_FILE_MAX} documents at a time`, 400);
    }
    const reviewingExisting = existingIds.length > 0;

    if (reviewingExisting) {
      // Never concatenate multiple waiting documents into one LLM prompt.
      // Extract each document independently (reusing any already-extracted results).
      const loaded = await Promise.all(existingIds.map((id) => getTripDocument(id)));
      if (loaded.some((doc) => !doc)) return error("Document not found", 404);
      const needExtract = loaded
        .filter((doc): doc is TripFolderDocument => Boolean(doc))
        .filter((doc) => doc.extractionStatus !== "ready" && doc.extractionStatus !== "needs_attention")
        .map((doc) => doc.id);

      if (needExtract.length > 0) {
        await extractTripDocuments(currentTrip(), needExtract, {
          sessionHash: session.tokenHash,
          userId: session.member.id,
        });
      }

      const refreshed = (await Promise.all(existingIds.map((id) => getTripDocument(id)))).filter(
        (doc): doc is TripFolderDocument => Boolean(doc),
      );
      const items: ImportItem[] = [];
      let anyTruncated = false;
      for (const doc of refreshed) {
        await audit(doc.id, "review_offered", { items: doc.extractedItems ?? [] });
        for (const item of doc.extractedItems ?? []) {
          items.push({ ...item, sourceDocumentId: item.sourceDocumentId ?? doc.id });
        }
        if ((doc.extractionWarnings ?? []).some((w) => w.toLowerCase().includes("long"))) {
          anyTruncated = true;
        }
      }
      // Waiting documents must remain untouched (`status = 'waiting'`) until the review is confirmed.
      return json({
        items,
        demo: !llmConfigured(),
        whatsapp: false,
        truncated: anyTruncated,
        documents: refreshed,
      });
    }

    for (const file of files) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const mime = assertDocument(bytes);
      const name = file.name?.trim() || (mime === "application/pdf" ? "Document.pdf" : "Photo");
      pendingFiles.push({ bytes, mime, name });
      if (mime === "application/pdf") {
        const extracted = await extractPdfTextAsync(bytes);
        sources.push({ text: extracted, scannedPdf: extracted.trim() ? undefined : bytes });
      } else {
        assertImage(bytes);
        const imageDataUrl = `data:${mime};base64,${bytes.toString("base64")}`;
        imageDataUrls.push(imageDataUrl);
        sources.push({ text: "", imageDataUrl });
      }
    }
    if (text) sources.push({ text });
    const previewText = sources.map(source => source.text).filter(Boolean).join("\n\n").slice(0, IMPORT_RAW_TEXT_MAX);

    if (!previewText && imageDataUrls.length === 0 && !(llmConfigured() && sources.some(s => s.scannedPdf))) {
      if (pendingFiles.some((file) => file.mime === "application/pdf")) {
        return error("Could not read that PDF. Paste the confirmation text, or leave the file in Documents.", 400);
      }
      return error("Paste a confirmation, add a WhatsApp export, add a PDF, or add a screenshot", 400);
    }
    const traceId = newId();
    await audit(null, "preview_started", { traceId });
    let original: ImportItem[] = [];
    let preparedText = "";
    const preview = await previewImport({
      observeOriginal: (items, prepared) => {
        original = items;
        preparedText = prepared;
      },
      text: previewText,
      sources,
      sessionHash: session.tokenHash,
      userId: session.member.id,
      filename,
    }).catch(async (err) => {
      await audit(null, "preview_failed", { traceId });
      throw err;
    });
    // Observe only. Direct previews do not run the folder retry policy.
    const signals = scanDocumentSignals(preparedText);
    const check = verifyDocumentExtraction(preparedText, signals, preview.items, preview);
    await classification(null, {
      traceId, source: preview.demo ? "demo" : "llm", attempt: "first",
      original, items: preview.items, issues: check.issues,
      evidence: {
        hasEventSignal: signals.hasEventSignal, hasTrainSignal: signals.hasTrainSignal,
        explicitRail: hasExplicitRailSignal(preparedText), hasHotelSignal: signals.hasHotelSignal,
        flightPairs: signals.airportPairs.length, truncated: preview.truncated,
      },
    });
    await audit(null, "selected", { traceId, attempt: "first", items: preview.items });
    // Never accept document IDs from a model. Only map indexes into this request.
    const sourceOf = (item: ImportItem) => sources.length === 1 ? 0 : item.sourceIndex;
    const categoryAt = (i: number) => categoryForImportItems(preview.items.filter(item => sourceOf(item) === i));
    await transaction(async () => {
      for (const [index, file] of pendingFiles.entries()) {
        folderDocuments.push(await addTripFile({ ...file, traceId, status: "kept", category: categoryAt(index) }));
      }
      if (text) {
        folderDocuments.push(
          await addTripEmail({
            traceId, text,
            filename: filename || undefined,
            name: exporting ? filename || "WhatsApp export" : undefined,
            status: "kept",
            category: categoryAt(pendingFiles.length),
          }),
        );
      }
      for (const [index, doc] of folderDocuments.entries()) {
        await audit(doc.id, "review_offered", { primaryId: doc.id, items: preview.items.filter(item => sourceOf(item) === index) });
      }
    });
    // The insert response lacks duplicate information. Read it back under the same trip scope.
    const documents = await Promise.all(folderDocuments.map(async doc => await getTripDocument(doc.id) ?? doc));
    return json({
      ...preview,
      items: preview.items.map(item => {
        const index = sourceOf(item);
        return { ...item, sourceDocumentId: index == null ? null : documents[index]?.id ?? null };
      }),
      documents,
    });
  });
}
