import { recordAiOutcome } from "@/lib/ai-health";
import { failureStatus, proposalChecks } from "@/lib/ai-review-checks";
import { audit, classification } from "@/lib/document-audit";
import { newId } from "@/lib/ids";
import { hasExplicitRailSignal } from "@/lib/train-import";
import type { ImportItem, TripFolderDocument } from "@/lib/contract";
import { previewSources } from "@/lib/import-sources";
import { extractTripDocuments, scanDocumentSignals, verifyDocumentExtraction } from "@/lib/document-extract";
import { error, json, withTrip } from "@/lib/http";
import { sectionEvidence } from "@/lib/import-diagnostics";
import { IMPORT_FILE_MAX } from "@/lib/import-itinerary";
import { previewImport } from "@/lib/import-plan";
import { readImportPdf } from "@/lib/pdf-text";
import { needsPdfScan } from "@/lib/office-proposals";
import { readImportFile } from "@/lib/import-file";
import { llmConfigured } from "@/lib/store";
import { currentTrip } from "@/lib/trip-context";
import { getTripDocument } from "@/lib/trip-documents";
import { IMPORT_RAW_TEXT_MAX, readWhatsAppExportFile } from "@/lib/whatsapp-export";

export const maxDuration = 300;

type PendingFile = {
  bytes: Buffer;
  mime: string;
  name: string;
};

function importFiles(form: FormData): File[] {
  const files: File[] = [];
  for (const [key, value] of form.entries()) {
    if (key === "export" || key === "documentId") continue;
    if (!(value instanceof File)) continue;
    files.push(value);
    if (files.length > IMPORT_FILE_MAX) break;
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
    const pendingFiles: PendingFile[] = [];
    const sources: { text: string; imageDataUrl?: string; scannedPdf?: Buffer; pdfSheet?: string; pdfTruncated?: boolean }[] = [];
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
      const { bytes, mime, text: officeText } = await readImportFile(file);
      const name = file.name?.trim() || (mime === "application/pdf" ? "Document.pdf" : "Photo");
      pendingFiles.push({ bytes, mime, name });
      if (officeText) {
        sources.push({ text: officeText });
      } else if (mime === "application/pdf") {
        const { text: extracted, pdfSheet, pdfTruncated } = await readImportPdf(bytes);
        sources.push({ text: extracted, pdfSheet, pdfTruncated, scannedPdf: needsPdfScan(extracted) ? bytes : undefined });
      } else {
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
      return error("Paste a plan or add a photo, PDF, .docx, .xlsx or WhatsApp export", 400);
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
      files: pendingFiles.map(({ name, mime }) => ({ name, mime })),
      text: previewText,
      sources,
      sessionHash: session.tokenHash,
      userId: session.member.id,
      filename,
    }).catch(async (err) => {
      if (llmConfigured()) recordAiOutcome("import", failureStatus(err), { proposal: true }, traceId);
      await audit(null, "preview_failed", { traceId });
      throw err;
    });
    if (sources.some(source => source.pdfTruncated)) preview.truncated = true;
    const signals = scanDocumentSignals(preparedText);
    const check = preview.warnings
      ? { ok: !preview.warnings.length && !!preview.items.length, issues: preview.warnings }
      : verifyDocumentExtraction(preparedText, signals, preview.items, preview);
    await classification(null, {
      traceId, source: preview.parserOnly ? "parser" : preview.demo ? "demo" : "llm", attempt: "first",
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
    const documents = await previewSources(traceId, pendingFiles, text, preview.whatsapp ? "WhatsApp export" : filename);
    await audit(null, "review_offered", { traceId, items: preview.items });
    if (!preview.demo && !preview.parserOnly) {
      const missing = documents.filter((_, i) => !preview.items.some(item => sourceOf(item) === i)).length;
      const checks = proposalChecks(preview.items, check.issues.length, missing, preview.truncated);
      recordAiOutcome("import", checks.verified ? "ok" : "partial", {
        ...sectionEvidence(preview.failureCounts),
        ...checks, hasFile: pendingFiles.length > 0, hasText: !!previewText, hasImage: !!imageDataUrls.length,
        corrected: original.some((item, index) => item.kind !== preview.items[index]?.kind),
      }, traceId);
    }
    return json({
      demo: preview.demo, whatsapp: preview.whatsapp, truncated: preview.truncated,
      warnings: preview.warnings, sectionProgress: preview.sectionProgress,
      incomplete: !check.ok || documents.some((_, i) => !preview.items.some(item => sourceOf(item) === i)),
      items: preview.items.map(item => {
        const index = sourceOf(item);
        return { ...item, attachmentDocumentId: null, sourceDocumentId: index == null ? null : documents[index]?.id ?? null };
      }),
      documents: documents.map((doc, i) => ({ ...doc, sectionProgress: preview.progressBySource?.[i] })),
    });
  });
}
