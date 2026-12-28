import type { ImportItem, TripFolderDocument } from "./contract";
import { sql } from "./db";
import { categoryForImportItems } from "./document-category";
import { parseSavedEmail } from "./email-text";
import { readImportFile } from "./import-file";
import { currentTripId, currentUser } from "./trip-context";
import { addTripEmail, addTripFile, hashEmailDocument, hashFileDocument } from "./trip-documents";
import { IMPORT_RAW_TEXT_MAX } from "./whatsapp-export";

type FileSource = { bytes: Buffer; name: string; mime: string };
type TextSource = { text: string; name: string };
type Source = FileSource | TextSource;

// Preview IDs never resolve to stored files. Only the requesting browser has
// the source bytes, including when an upload is canceled or a tab is closed.
export async function previewSources(traceId: string, files: FileSource[], text: string, filename: string) {
  const sources: Source[] = [...files];
  if (text) sources.push({ text, name: parseSavedEmail(text, filename).name });
  const hashes = sources.map(source => "bytes" in source ? hashFileDocument(source.bytes)
    : hashEmailDocument(source.name, parseSavedEmail(source.text).body));
  const matches = await sql<{ content_hash: string }>(
    "select content_hash from trip_documents where trip_id = $1 and deleted_at is null and content_hash = any($2::text[]) and created_by = $3",
    [currentTripId(), hashes, currentUser().id],
  );
  const seen = new Set(matches.map(row => row.content_hash));
  return sources.map((source, i): TripFolderDocument => {
    const isDuplicate = seen.has(hashes[i]!);
    seen.add(hashes[i]!);
    return {
      id: `preview:${traceId}:${i}`, name: source.name.slice(0, 160), status: "waiting",
      kind: "bytes" in source ? "file" : "email",
      mime: "bytes" in source ? source.mime : "text/plain",
      body: "text" in source ? source.text : "", imageId: null,
      createdAt: new Date().toISOString(), category: null, isDuplicate,
      attachedKind: null, attachedId: null, attachedLabel: null,
    };
  });
}

function invalidSource(): never {
  throw Object.assign(new Error("Check the original documents and reopen the review."), { status: 400 });
}

export async function readApprovedSources(form: FormData | undefined, approved: string[]) {
  const sources = new Map<string, Source>();
  for (const id of approved) {
    const parts = form?.getAll("source:" + id);
    if (!parts || parts.length !== 1) invalidSource();
    const part = parts[0]!;
    if (typeof part === "string") {
      if (!part.trim() || part.length > IMPORT_RAW_TEXT_MAX) invalidSource();
      const name = form?.get("name:" + id);
      sources.set(id, { text: part, name: typeof name === "string" ? name.slice(0, 160) : "" });
    } else {
      const { bytes, mime } = await readImportFile(part);
      sources.set(id, { bytes, mime, name: part.name.slice(0, 160) });
    }
  }
  return sources;
}

// Run after the idempotency check, inside the same transaction as the plan.
export async function publishSources(items: ImportItem[], sources: Map<string, Source>) {
  const ids = new Map<string, string>();
  const leaveDocumentIds: string[] = [];
  for (const [id, source] of sources) {
    const selected = items.filter(item => item.sourceDocumentId === id);
    const props = {
      status: "kept" as const,
      traceId: id.split(":")[1],
      category: categoryForImportItems(selected),
    };
    const doc = "bytes" in source
      ? await addTripFile({ ...source, ...props })
      : await addTripEmail({ ...source, ...props });
    ids.set(id, doc.id);
    if (!selected.length) leaveDocumentIds.push(doc.id);
  }
  return {
    items: items.map(item => ({ ...item, sourceDocumentId: ids.get(item.sourceDocumentId ?? "") ?? null })),
    documentIds: [...ids.values()],
    leaveDocumentIds,
  };
}
