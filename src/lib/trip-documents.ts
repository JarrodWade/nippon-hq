import { WAITING_DOCUMENT_MAX } from "./import-itinerary";
import { audit } from "./document-audit";
import { createHash } from "node:crypto";
import { lockPlanChanges } from "./changes";
import {
  extractionStatusSchema,
  sectionProgressSchema,
  type SectionProgress,
  importItemSchema,
  type ExtractionStatus,
  type ImportItem,
  type TripFolderDocument,
} from "./contract";
import { sql, transaction } from "./db";
import { isDocumentCategory, type DocumentCategory } from "./document-category";
import { parseSavedEmail, stripForwardPrefix } from "./email-text";
import { newId } from "./ids";
import { currentTripId, currentUser } from "./trip-context";
import { saveImage } from "./store";

export const TRIP_DOCUMENT_MAX = 100;
export { WAITING_DOCUMENT_MAX };
const EMAIL_BODY_MAX = 200_000;
const BODY_PREVIEW_MAX = 4000;
export const EXTRACTION_STALE_SECONDS = 300;

export type ExtractionMeta = {
  charCount?: number;
  truncated?: boolean;
  warnings?: string[];
  retried?: boolean;
  source?: "parser" | "llm" | "demo";
  mergedDocumentIds?: string[];
  sectionProgress?: SectionProgress;
  sectionFailures?: import("./import-diagnostics").FailureCounts;
};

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
  source_inbound_id: string | null;
  ticket_url?: string | null;
  content_hash: string | null;
  extraction_status: string | null;
  extracted_items: unknown;
  extraction_meta: unknown;
  extraction_error: string | null;
  extraction_attempts: number | null;
  extraction_started_at: string | null;
  extracted_at: string | null;
  is_duplicate?: boolean;
};

const DOCUMENT_SELECT = `d.id, d.image_id, d.name, d.mime, d.kind, d.body, d.status, d.category, d.created_at::text,
  d.attached_kind, d.attached_id, d.attached_label,
  d.source_inbound_id, d.content_hash, d.extraction_status, d.extracted_items, d.extraction_meta,
  d.extraction_error, d.extraction_attempts, d.extraction_started_at::text, d.extracted_at::text,
  exists (
    select 1 from trip_documents other
    where other.trip_id = d.trip_id and other.created_by = d.created_by
      and other.deleted_at is null
      and other.id <> d.id
      and other.content_hash is not null
      and other.content_hash = d.content_hash
      and (
        (other.status <> 'waiting' and d.status = 'waiting')
        or (
          (other.status = 'waiting') = (d.status = 'waiting')
          and (other.created_at < d.created_at or (other.created_at = d.created_at and other.id < d.id))
        )
      )
  ) as is_duplicate`;

const DOCUMENT_RETURNING = `id, image_id, name, mime, kind, body, status, category, created_at::text,
  attached_kind, attached_id, attached_label,
  source_inbound_id, content_hash, extraction_status, extracted_items, extraction_meta,
  extraction_error, extraction_attempts, extraction_started_at::text, extracted_at::text`;

const ATTACHED_KINDS = ["stay", "flight", "train", "idea", "city", "day"] as const;

function attachedKind(value: string | null): TripFolderDocument["attachedKind"] {
  return ATTACHED_KINDS.includes(value as (typeof ATTACHED_KINDS)[number])
    ? (value as TripFolderDocument["attachedKind"])
    : null;
}

function parseExtractionStatus(value: string | null | undefined): ExtractionStatus {
  const parsed = extractionStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : "idle";
}

function parseExtractedItems(raw: unknown): ImportItem[] {
  const list = typeof raw === "string" ? safeJsonParse(raw) : raw;
  if (!Array.isArray(list)) return [];
  const items: ImportItem[] = [];
  for (const entry of list) {
    const parsed = importItemSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

function parseExtractionMeta(raw: unknown): ExtractionMeta | null {
  const parsed = typeof raw === "string" ? safeJsonParse(raw) : raw;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed as ExtractionMeta;
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function normalizeEmailHashText(name: string, body: string): string {
  const normalizedName = stripForwardPrefix(name).toLowerCase().replace(/\s+/g, " ").trim();
  const normalizedBody = body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^(?:>\s*)+/, "").trim())
    .filter(Boolean)
    .join("\n")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return `${normalizedName}\n${normalizedBody}`;
}

export function hashEmailDocument(name: string, body: string): string {
  return createHash("sha256").update(normalizeEmailHashText(name, body)).digest("hex");
}

export function hashFileDocument(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function folderDocumentFromRow(row: DocumentRow, includeBody = false): TripFolderDocument {
  const meta = parseExtractionMeta(row.extraction_meta);
  const progress = sectionProgressSchema.safeParse(meta?.sectionProgress);
  const warnings = Array.isArray(meta?.warnings)
    ? meta.warnings.filter((w): w is string => typeof w === "string" && w.trim().length > 0)
    : [];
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
    extractionStatus: parseExtractionStatus(row.extraction_status),
    extractionStartedAt: row.extraction_started_at ? new Date(row.extraction_started_at).toISOString() : null,
    extractedItems: parseExtractedItems(row.extracted_items),
    extractionWarnings: warnings,
    ...(progress.success && { sectionProgress: progress.data }),
    extractionError: row.extraction_error ?? null,
    isDuplicate: Boolean(row.is_duplicate),
    sourceInboundId: row.source_inbound_id ?? null,
    ...(row.ticket_url ? { ticketUrl: row.ticket_url } : {}),
  };
}

export async function listTripDocuments(): Promise<TripFolderDocument[]> {
  const rows = await sql<DocumentRow>(
    `select ${DOCUMENT_SELECT},
       (select m.ticket_url from inbound_mail m
         where d.kind='email' and m.id=d.source_inbound_id and m.owner_user_id=$2
           and m.trip_id=$1 and m.status='placed') as ticket_url
     from trip_documents d
     where d.trip_id = $1 and d.created_by=$2 and d.deleted_at is null
     order by d.created_at desc, d.id desc`,
    [currentTripId(),currentUser().id],
  );
  return rows.map((row) => folderDocumentFromRow(row));
}

export async function getTripDocument(id: string): Promise<TripFolderDocument | null> {
  const rows = await sql<DocumentRow>(
    `select ${DOCUMENT_SELECT}
     from trip_documents d
     where d.id = $1 and d.trip_id = $2 and d.created_by=$3 and d.deleted_at is null`,
    [id, currentTripId(), currentUser().id],
  );
  return rows[0] ? folderDocumentFromRow(rows[0], true) : null;
}

export async function addTripFile(input: {
  bytes: Buffer;
  mime: string;
  name: string;
  status?: "waiting" | "kept";
  category?: DocumentCategory | null;
  sourceInboundId?: string | null;
  traceId?: string;
  extractionStatus?: ExtractionStatus;
}): Promise<TripFolderDocument> {
  return transaction(async () => {
    const status = input.status ?? "waiting";
    await assertRoom(status === "waiting");
    const imageId = await saveImage(input.mime, input.bytes, input.name, "original");
    return insertDocument({
      imageId,
      name: input.name,
      mime: input.mime,
      kind: "file",
      body: "",
      status,
      category: input.category ?? null,
      traceId: input.traceId,
      sourceInboundId: input.sourceInboundId ?? null,
      contentHash: hashFileDocument(input.bytes),
      extractionStatus: input.extractionStatus ?? (status === "waiting" ? "queued" : "idle"),
    });
  });
}

export async function addTripEmail(input: {
  name?: string;
  text: string;
  filename?: string;
  status?: "waiting" | "kept";
  category?: DocumentCategory | null;
  sourceInboundId?: string | null;
  traceId?: string;
  extractionStatus?: ExtractionStatus;
}): Promise<TripFolderDocument> {
  return transaction(async () => {
    const status = input.status ?? "waiting";
    await assertRoom(status === "waiting");
    const parsed = parseSavedEmail(input.text, input.filename ?? input.name ?? "");
    const body = parsed.body.trim();
    if (!body) throw Object.assign(new Error("Paste the email text"), { status: 400 });
    const name = (stripForwardPrefix(input.name ?? "") || parsed.name).slice(0, 160);
    const trimmedBody = body.slice(0, EMAIL_BODY_MAX);
    return insertDocument({
      imageId: null,
      name,
      mime: "text/plain",
      kind: "email",
      body: trimmedBody,
      status,
      category: input.category ?? null,
      traceId: input.traceId,
      sourceInboundId: input.sourceInboundId ?? null,
      contentHash: hashEmailDocument(name, trimmedBody),
      extractionStatus: input.extractionStatus ?? (status === "waiting" ? "queued" : "idle"),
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
    extractionStatus?: ExtractionStatus;
    extractionError?: string | null;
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
    const extractionStatus = patch.extractionStatus === undefined ? current.extractionStatus : patch.extractionStatus;
    const extractionError = patch.extractionError === undefined ? current.extractionError : patch.extractionError;
    const rows = await sql<DocumentRow>(
      `update trip_documents
       set status = $3,
           category = $4,
           attached_kind = $5,
           attached_id = $6,
           attached_label = $7,
           extraction_status = $8,
           extraction_error = $9
       where id = $1 and trip_id = $2 and created_by=$10 and deleted_at is null
       returning ${DOCUMENT_RETURNING}`,
      [id, currentTripId(), status, category, attachedKind, attachedId, attachedLabel, extractionStatus, extractionError, currentUser().id],
    );
    if (!rows[0]) return null;
    await audit(id, patch.attachedId ? "attached" : "updated", {
      status: extractionStatus, category, targetKind: patch.attachedKind, targetId: patch.attachedId,
    });
    return getTripDocument(id);
  });
}

/**
 * Atomic lease claim for per-document extraction.
 * Even a forced retry needs a waiting document. Explicit re-reads requeue it first.
 * Prevents duplicate concurrent extraction while allowing stale 'reading' rows (after the worker time limit) to recover.
 */
export async function claimDocumentForExtraction(
  id: string,
  options: { force?: boolean } = {},
): Promise<(TripFolderDocument & { attempt: number }) | null> {
  const tripId = currentTripId();
  const predicate = options.force
    ? `(extraction_status in ('idle', 'queued', 'failed', 'ready', 'needs_attention')
        or (extraction_status = 'reading' and (extraction_started_at is null or extraction_started_at < now() - interval '${EXTRACTION_STALE_SECONDS} seconds')))`
    : `(extraction_status in ('idle', 'queued', 'failed')
        or (extraction_status = 'reading' and (extraction_started_at is null or extraction_started_at < now() - interval '${EXTRACTION_STALE_SECONDS} seconds')))`;

  const rows = await sql<DocumentRow>(
    `update trip_documents
     set extraction_status = 'reading',
         extraction_started_at = now(),
         extraction_attempts = extraction_attempts + 1,
         extraction_error = null
     where id = $1
       and trip_id = $2 and created_by=$3
       and status = 'waiting'
       and deleted_at is null
       and ${predicate}
     returning ${DOCUMENT_RETURNING}`,
    [id, tripId,currentUser().id],
  );
  if (!rows[0]) return null;
  return { ...folderDocumentFromRow(rows[0], true), attempt: Number(rows[0].extraction_attempts) };
}

/**
 * Persist extraction output without changing folder disposition (`status` remains `'waiting'`).
 */
export async function saveDocumentExtraction(
  id: string,
  result: ({ attempt: number } | { reviewed: true }) & {
    runId?: string;
    primaryId?: string;
    extractionStatus: "ready" | "needs_attention" | "failed";
    extractedItems: ImportItem[];
    extractionMeta?: ExtractionMeta | null;
    extractionError?: string | null;
    category?: DocumentCategory | null;
  },
): Promise<TripFolderDocument | null> {
  return transaction(async () => {
    const tripId = currentTripId();
    const rows = await sql<DocumentRow>(
      `update trip_documents
       set extraction_status = $3,
           extracted_items = $4::jsonb,
           extraction_meta = case
             when $8::integer is null then coalesce(extraction_meta,'{}'::jsonb) || $5::jsonb
             when ($5::jsonb ? 'sectionProgress' or $3='failed')
               and extraction_meta ? 'resume'
               then coalesce($5::jsonb, '{}'::jsonb) || jsonb_build_object('resume', extraction_meta->'resume')
             else $5::jsonb end,
           extraction_error = $6,
           extracted_at = now(),
           category = coalesce($7, category)
       where id = $1 and trip_id = $2 and created_by=$9 and deleted_at is null and status = 'waiting'
         and ($8::integer is null or (extraction_status = 'reading' and extraction_attempts = $8))
       returning ${DOCUMENT_RETURNING}`,
      [
        id,
        tripId,
        result.extractionStatus,
        JSON.stringify(result.extractedItems),
        result.extractionMeta ? JSON.stringify(result.extractionMeta) : null,
        result.extractionError ?? null,
        result.category ?? null,
        "attempt" in result ? result.attempt : null,
        currentUser().id,
      ],
    );
    if (!rows[0]) return null;
    await audit(id, "stored", {
      runId: result.runId, primaryId: result.primaryId, status: result.extractionStatus,
      items: result.extractedItems, category: result.category,
    });
    return getTripDocument(id);
  });
}

/**
 * Reset a document (including kept/failed/needs_attention) back to waiting + queued for Re-read.
 */
export async function requeueDocumentForExtraction(id: string): Promise<TripFolderDocument | null> {
  return transaction(async () => {
    await lockFolder();
    const current = await getTripDocument(id);
    if (!current) return null;
    if (current.status !== "waiting") await assertRoom(true, false);
    const rows = await sql<DocumentRow>(
      `update trip_documents
       set status = 'waiting',
           extraction_status = 'queued',
           extraction_error = null,
           extraction_started_at = null,
           extracted_at = null
       where id = $1 and trip_id = $2 and created_by=$3 and deleted_at is null
        and (extraction_status <> 'reading' or extraction_started_at is null
          or extraction_started_at < now() - interval '${EXTRACTION_STALE_SECONDS} seconds')
       returning ${DOCUMENT_RETURNING}`,
      [id, currentTripId(), currentUser().id],
    );
    if (!rows[0]) throw Object.assign(new Error("Already reading this document."), { status: 409 });
    await audit(id, "requeued");
    return getTripDocument(id);
  });
}

/** List waiting documents that still need extraction (queued, idle, failed, or stale reading). */
export async function listDocumentsNeedingExtraction(documentIds?: string[]): Promise<TripFolderDocument[]> {
  const tripId = currentTripId();
  const params: unknown[] = [tripId,currentUser().id];
  let idFilter = "";
  if (documentIds && documentIds.length > 0) {
    params.push(documentIds);
    idFilter = `and d.id = any($3::text[])`;
  }
  const rows = await sql<DocumentRow>(
    `select ${DOCUMENT_SELECT}
     from trip_documents d
     where d.trip_id = $1 and d.created_by=$2
       and d.deleted_at is null
       and d.status = 'waiting'
       ${idFilter}
       and (
         d.extraction_status in ('idle', 'queued', 'failed')
         or (d.extraction_status = 'reading' and (d.extraction_started_at is null or d.extraction_started_at < now() - interval '${EXTRACTION_STALE_SECONDS} seconds'))
       )
     order by d.created_at asc, d.id asc`,
    params,
  );
  return rows.map((row) => folderDocumentFromRow(row, true));
}

export async function deleteTripDocument(id: string): Promise<boolean> {
  return transaction(async () => {
    await lockPlanChanges();
    await lockFolder();
    const [removed] = await sql<{ image_id: string | null; source_inbound_id: string | null; kind: string }>(
      `update trip_documents set deleted_at = now()
       where id = $1 and trip_id = $2 and created_by=$3 and deleted_at is null
       returning image_id, source_inbound_id, kind`,
      [id, currentTripId(), currentUser().id],
    );
    if (!removed) return false;
    await audit(id, "removed");
    if (removed.kind === "email" && removed.source_inbound_id) {
      await sql("update inbound_mail set ticket_url = null where id=$1 and trip_id=$2 and owner_user_id=$3",
        [removed.source_inbound_id, currentTripId(), currentUser().id]);
    }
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

async function insertDocument(input: {
  imageId: string | null;
  name: string;
  mime: string;
  kind: "file" | "email";
  body: string;
  status: "waiting" | "kept";
  category: DocumentCategory | null;
  sourceInboundId: string | null;
  traceId?: string;
  contentHash: string | null;
  extractionStatus: ExtractionStatus;
}): Promise<TripFolderDocument> {
  const id = newId();
  const name = input.name.trim().slice(0, 160) || (input.kind === "email" ? "Saved email" : "Document");
  await sql(
    `insert into trip_documents (
       id, trip_id, image_id, name, mime, kind, body, status, category, created_by,
       source_inbound_id, content_hash, extraction_status
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
      input.sourceInboundId,
      input.contentHash,
      input.extractionStatus,
    ],
  );
  const saved = await getTripDocument(id);
  if (!saved) throw new Error("Could not save that document");
  await audit(id, "uploaded", {
    traceId: input.traceId ?? input.sourceInboundId ?? id,
    fileId: input.imageId, source: input.kind, inboundId: input.sourceInboundId, status: input.extractionStatus, category: input.category,
  });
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
