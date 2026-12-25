export const DOCUMENT_MAX = 30;

export type TripDocument = {
  id: string;
  name: string;
  mime: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseDocuments(value: unknown, fallbackImageId?: string | null): TripDocument[] {
  const raw = typeof value === "string" ? safeJson(value) : value;
  const list = Array.isArray(raw) ? raw : [];
  const docs: TripDocument[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const row = asRecord(item);
    const id = typeof row?.id === "string" ? row.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = typeof row?.name === "string" && row.name.trim() ? row.name.trim().slice(0, 160) : "Document";
    const mime = typeof row?.mime === "string" && row.mime.trim() ? row.mime.trim() : "application/octet-stream";
    docs.push({ id, name, mime });
    if (docs.length >= DOCUMENT_MAX) break;
  }
  if (docs.length === 0 && fallbackImageId) {
    return [{ id: fallbackImageId, name: "Confirmation photo", mime: "image/jpeg" }];
  }
  return docs;
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}

export function firstImageId(docs: TripDocument[]): string | null {
  return docs.find((doc) => doc.mime.startsWith("image/"))?.id ?? null;
}

export function documentsFromInput(
  documents: TripDocument[] | undefined,
  confirmationImageId: string | null | undefined,
): TripDocument[] {
  if (documents) return parseDocuments(documents);
  if (confirmationImageId) {
    return [{ id: confirmationImageId, name: "Confirmation photo", mime: "image/jpeg" }];
  }
  return [];
}

export function isImageDocument(doc: TripDocument): boolean {
  return doc.mime.startsWith("image/");
}

export function documentTypeLabel(doc: { kind?: string; mime: string }): string {
  if (doc.kind === "email" || doc.mime === "text/plain" || doc.mime === "message/rfc822") return "Email";
  if (doc.mime === "application/pdf") return "PDF";
  if (doc.mime.startsWith("image/")) return "Photo";
  if (doc.mime.includes("word") || doc.mime === "application/msword" || doc.mime.includes("rtf") || doc.mime.includes("opendocument")) {
    return "Doc";
  }
  if (doc.mime.includes("sheet") || doc.mime === "text/csv") return "Sheet";
  return "File";
}
