import { sql, transaction } from "./db";
import { currentTripId, currentUser } from "./trip-context";
import type { ExtractionStatus, ImportItem, TripFolderDocument } from "./contract";
import { isDocumentCategory } from "./document-category";

type Event = "uploaded" | "inbound_approved" | "inbound_assigned" | "preview_started" | "preview_failed"
  | "extract_started" | "classified" | "retry_started" | "retry_failed" | "selected" | "stored"
  | "review_offered" | "review_confirmed" | "skipped" | "deferred" | "saved" | "replayed"
  | "created" | "reused" | "attached" | "unmatched" | "updated" | "requeued" | "removed";

type Evidence = {
  hasEventSignal: boolean;
  hasTrainSignal: boolean;
  explicitRail: boolean;
  hasHotelSignal: boolean;
  flightPairs: number;
  truncated: boolean;
};

type Details = {
  traceId?: string;
  fileId?: string | null;
  runId?: string;
  inboundId?: string | null;
  primaryId?: string;
  targetKind?: TripFolderDocument["attachedKind"] | "train";
  targetId?: string | null;
  index?: number;
  changeId?: number | null;
  source?: "file" | "email" | "demo" | "parser" | "llm";
  status?: ExtractionStatus;
  category?: string | null;
  attempt?: "first" | "retry";
  items?: Pick<ImportItem, "kind" | "category">[];
  original?: Pick<ImportItem, "kind" | "category">[];
  issues?: string[];
  evidence?: Evidence;
};

function classifications(items: Details["items"]) {
  return items?.map(({ kind, category }) => ({
    kind: ["hotel", "flight", "idea", "train"].includes(kind) ? kind : "unknown",
    event: category === "events",
  }));
}

function issueCode(issue: string) {
  if (issue.startsWith("Concert or event ticket")) return "event_as_train";
  if (issue.startsWith("Event or ticket")) return "missing_event";
  if (issue.startsWith("Missing flight")) return "missing_leg";
  if (issue.startsWith("Hotel confirmation")) return "missing_hotel";
  if (issue.startsWith("Hotel ")) return "incomplete_hotel";
  if (issue.startsWith("No booking")) return "empty";
  return "other";
}

// Project individual codes only. Never serialize an input object, model response or error.
// Resolve document IDs against the active trip, including IDs supplied by save clients.
export async function audit(id: string | null, event: Event, d: Details = {}) {
  const details = {
    runId: d.runId, inboundId: d.inboundId, primaryId: d.primaryId,
    index: d.index, changeId: d.changeId, source: d.source, status: d.status,
    category: isDocumentCategory(d.category) ? d.category : undefined,
    attempt: d.attempt, items: classifications(d.items), original: classifications(d.original),
    issues: d.issues?.map(issueCode),
  };
  const [row] = await sql<{ seq: string }>(
    `insert into document_audit(trip_id, trace_id, document_id, actor_id, event, target_kind, target_id, details, file_id)
     select $1, coalesce($2, (select trace_id from document_audit
       where trip_id=$1 and document_id=$3 and event='uploaded' order by seq limit 1), $3),
       $3, $4, $5, $6, $7, $8::jsonb, $9
     where $3::text is null or exists (select 1 from trip_documents where trip_id=$1 and id=$3 and created_by=$4)
     returning seq`,
    [currentTripId(), d.traceId, id, currentUser().id, event, d.targetKind, d.targetId, JSON.stringify(details), d.fileId],
  );
  const e = d.evidence;
  if (row && e) {
    await sql(`insert into document_decision_evidence
      (event_seq,event_signal,rail_signal,explicit_rail,hotel_signal,flight_pairs,truncated)
      values ($1,$2,$3,$4,$5,$6,$7)`,
      [row.seq, e.hasEventSignal, e.hasTrainSignal, e.explicitRail, e.hasHotelSignal, e.flightPairs, e.truncated]);
  }
}

// Model calls run outside the state transaction. An observation failure must
// never be treated as a model failure or change the winning classification.
function observationFailed() {
  console.warn("Document extraction observation unavailable");
}

export async function observeExtraction(id: string, event: "extract_started" | "retry_started" | "retry_failed" | "selected", d: Details) {
  await audit(id, event, d).catch(observationFailed);
}

export async function classification(id: string | null, d: Details) {
  await transaction(() => audit(id, "classified", d)).catch(observationFailed);
}

// Only link files from an actual upload in this trip. The caller supplies ID
// differences from History, never the private before/after rows.
export async function auditFileChanges(kind: string, id: string, changeId: number, before: string[], after: string[]) {
  const added = after.filter((file) => !before.includes(file));
  const removed = before.filter((file) => !after.includes(file));
  if (!added.length && !removed.length) return;
  await sql(
    `insert into document_audit(trip_id, trace_id, document_id, file_id, actor_id, event, target_kind, target_id, details)
     select trip_id, trace_id, document_id, file_id, $2,
       case when file_id=any($3::text[]) then 'file_attached' else 'file_detached' end,
       $4, $5, jsonb_build_object('changeId', $6::bigint)
     from document_audit where trip_id=$1 and event='uploaded' and file_id=any($7::text[])`,
    [currentTripId(), currentUser().id, added, kind, id, changeId, [...added, ...removed]],
  );
}
