import { lockPlanChanges } from "./changes";
import type { TripDocument, TripFolderDocument } from "./contract";
import { sql, transaction } from "./db";
import { isDocumentCategory, type DocumentCategory } from "./document-category";
import { parseSavedEmail, stripForwardPrefix } from "./email-text";
import { IMPORT_FILE_MAX } from "./import-itinerary";
import { newId } from "./ids";
import { extractPdfText } from "./pdf-text";
import { currentTripId, currentUser } from "./trip-context";
import { getImage, saveImage } from "./store";

export const TRIP_DOCUMENT_MAX = 100;
export const WAITING_DOCUMENT_MAX = 20;
const EMAIL_BODY_MAX = 200_000;
const BODY_PREVIEW_MAX = 4000;

type DocumentRow = {
  id: string;
  image_id: string | null;
  name: string;
  mime: string;
  kind: "file" | "email";
  body: string;
  status: "waiting" | "kept" | "placed";
  category: string | null;
  created_at: string;
  attached_kind: string | null;
  attached_id: string | null;
  attached_label: string | null;
};

const DOCUMENT_SELECT = `id, image_id, name, mime, kind, body, status, category, created_at::text,
  attached_kind, attached_id, attached_label`;

const ATTACHED_KINDS = ["stay", "flight", "idea", "city", "day"] as const;

function attachedKind(value: string | null): TripFolderDocument["attachedKind"] {
  return ATTACHED_KINDS.includes(value as (typeof ATTACHED_KINDS)[number])
    ? (value as TripFolderDocument["attachedKind"])
    : null;
}

export function folderDocumentFromRow(row: DocumentRow, includeBody = false): TripFolderDocument {
  return {
    id: row.id,
    name: row.kind === "email" ? stripForwardPrefix(row.name) || "Saved email" : row.name,
    mime: row.mime,
    kind: row.kind,
    status: row.status === "placed" ? "kept" : row.status,
    category: isDocumentCategory(row.category) ? row.category : null,
    imageId: row.image_id,
    body: includeBody ? row.body : row.body.slice(0, BODY_PREVIEW_MAX),
    createdAt: row.created_at,
    attachedKind: attachedKind(row.attached_kind),
    attachedId: row.attached_id,
    attachedLabel: row.attached_label,
  };
}

export async function listTripDocuments(): Promise<TripFolderDocument[]> {
  const rows = await sql<DocumentRow>(
    `select ${DOCUMENT_SELECT}
     from trip_documents
     where trip_id = $1 and deleted_at is null
     order by created_at desc, id desc`,
    [currentTripId()],
  );
  return rows.map((row) => folderDocumentFromRow(row));
}

export async function getTripDocument(id: string): Promise<TripFolderDocument | null> {
  const rows = await sql<DocumentRow>(
    `select ${DOCUMENT_SELECT}
     from trip_documents
     where id = $1 and trip_id = $2 and deleted_at is null`,
    [id, currentTripId()],
  );
  return rows[0] ? folderDocumentFromRow(rows[0], true) : null;
}

export async function addTripFile(input: {
  bytes: Buffer;
  mime: string;
  name: string;
  status?: "waiting" | "kept";
  category?: DocumentCategory | null;
}): Promise<TripFolderDocument> {
  return transaction(async () => {
    const status = input.status ?? "waiting";
    await assertRoom(status === "waiting");
    const imageId = await saveImage(input.mime, input.bytes, input.name);
    return insertDocument({
      imageId,
      name: input.name,
      mime: input.mime,
      kind: "file",
      body: "",
      status,
      category: input.category ?? null,
    });
  });
}

export async function addTripEmail(input: {
  name?: string;
  text: string;
  filename?: string;
  status?: "waiting" | "kept";
  category?: DocumentCategory | null;
}): Promise<TripFolderDocument> {
  return transaction(async () => {
    const status = input.status ?? "waiting";
    await assertRoom(status === "waiting");
    const parsed = parseSavedEmail(input.text, input.filename ?? input.name ?? "");
    const body = parsed.body.trim();
    if (!body) throw Object.assign(new Error("Paste the email text"), { status: 400 });
    return insertDocument({
      imageId: null,
      name: (stripForwardPrefix(input.name ?? "") || parsed.name).slice(0, 160),
      mime: "text/plain",
      kind: "email",
      body: body.slice(0, EMAIL_BODY_MAX),
      status,
      category: input.category ?? null,
    });
  });
}

export async function setTripDocumentStatus(
  id: string,
  status: "waiting" | "kept" | "placed",
): Promise<TripFolderDocument | null> {
  return updateTripDocument(id, { status: status === "placed" ? "kept" : status });
}

export async function updateTripDocument(
  id: string,
  patch: {
    status?: "waiting" | "kept" | "placed";
    category?: DocumentCategory | null;
    attachedKind?: TripFolderDocument["attachedKind"];
    attachedId?: string | null;
    attachedLabel?: string | null;
  },
): Promise<TripFolderDocument | null> {
  return transaction(async () => {
    await lockFolder();
    const current = await getTripDocument(id);
    if (!current) return null;
    const status = patch.status === "placed" ? "kept" : (patch.status ?? current.status);
    if (status === "waiting" && current.status !== "waiting") await assertRoom(true, false);
    const category = patch.category === undefined ? current.category : patch.category;
    const attachedKind = patch.attachedKind === undefined ? current.attachedKind : patch.attachedKind;
    const attachedId = patch.attachedId === undefined ? current.attachedId : patch.attachedId;
    const attachedLabel = patch.attachedLabel === undefined ? current.attachedLabel : patch.attachedLabel;
    const rows = await sql<DocumentRow>(
      `update trip_documents set status = $3, category = $4, attached_kind = $5, attached_id = $6, attached_label = $7
       where id = $1 and trip_id = $2 and deleted_at is null
       returning ${DOCUMENT_SELECT}`,
      [id, currentTripId(), status, category, attachedKind, attachedId, attachedLabel],
    );
    return rows[0] ? folderDocumentFromRow(rows[0], true) : null;
  });
}

export async function deleteTripDocument(id: string): Promise<boolean> {
  return transaction(async () => {
    await lockPlanChanges();
    await lockFolder();
    const [removed] = await sql<{ image_id: string | null }>(
      `update trip_documents set deleted_at = now()
       where id = $1 and trip_id = $2 and deleted_at is null
       returning image_id`,
      [id, currentTripId()],
    );
    if (!removed) return false;
    if (removed.image_id) {
      await sql(
        `delete from images where id = $1 and trip_id = $2
         and id in (select id from reclaimable_folder_images where id = $1)`,
        [removed.image_id, currentTripId()],
      );
    }
    return true;
  });
}

export async function sourceDocumentsForImport(ids: string[]): Promise<{
  documents: TripDocument[];
  folderDocuments: TripFolderDocument[];
  imageDataUrls: string[];
  pdfTexts: string[];
  emailTexts: string[];
}> {
  const documents: TripDocument[] = [];
  const folderDocuments: TripFolderDocument[] = [];
  const imageDataUrls: string[] = [];
  const pdfTexts: string[] = [];
  const emailTexts: string[] = [];
  for (const id of ids.slice(0, IMPORT_FILE_MAX)) {
    const doc = await getTripDocument(id);
    if (!doc) continue;
    folderDocuments.push(doc);
    if (doc.kind === "email") {
      emailTexts.push(doc.body);
      continue;
    }
    if (!doc.imageId) continue;
    const image = await getImage(doc.imageId);
    if (!image || image.tripId !== currentTripId()) continue;
    documents.push({ id: imageIdOrDoc(doc), name: doc.name, mime: doc.mime });
    if (doc.mime.startsWith("image/")) {
      imageDataUrls.push(`data:${doc.mime};base64,${image.bytes.toString("base64")}`);
    } else if (doc.mime === "application/pdf") {
      const text = extractPdfText(image.bytes);
      if (text) pdfTexts.push(text);
    }
  }
  return { documents, folderDocuments, imageDataUrls, pdfTexts, emailTexts };
}

async function insertDocument(input: {
  imageId: string | null;
  name: string;
  mime: string;
  kind: "file" | "email";
  body: string;
  status: "waiting" | "kept";
  category: DocumentCategory | null;
}): Promise<TripFolderDocument> {
  const id = newId();
  const name = input.name.trim().slice(0, 160) || (input.kind === "email" ? "Saved email" : "Document");
  await sql(
    `insert into trip_documents (id, trip_id, image_id, name, mime, kind, body, status, category, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      currentTripId(),
      input.imageId,
      name,
      input.mime,
      input.kind,
      input.body,
      input.status,
      input.category,
      currentUser().id,
    ],
  );
  const saved = await getTripDocument(id);
  if (!saved) throw new Error("Could not save that document");
  return saved;
}

async function lockFolder() {
  // Share the same per-trip lock across forwarded mail, imports, uploads and status edits.
  await sql("select pg_advisory_xact_lock(87231404, hashtext($1))", [currentTripId()]);
}

async function assertRoom(waiting: boolean, inserting = true): Promise<void> {
  await lockFolder();
  const [counts] = await sql<{ total: number; waiting: number }>(
    `select count(*)::int as total, (count(*) filter (where status = 'waiting'))::int as waiting
     from trip_documents where trip_id = $1 and deleted_at is null`,
    [currentTripId()],
  );
  if (!counts) throw new Error("Could not count documents");
  if (inserting && counts.total >= TRIP_DOCUMENT_MAX) {
    throw Object.assign(new Error("Documents folder is full"), { status: 429 });
  }
  if (waiting && counts.waiting >= WAITING_DOCUMENT_MAX) {
    throw Object.assign(new Error("Review the waiting documents first"), { status: 429 });
  }
}

function imageIdOrDoc(doc: TripFolderDocument): string {
  return doc.imageId ?? doc.id;
}
