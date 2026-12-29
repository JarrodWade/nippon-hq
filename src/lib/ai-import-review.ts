import { isAiPilotActive, recordAiOutcome } from "./ai-health";
import { failureStatus, reviewChanges } from "./ai-review-checks";
import type { ImportItem } from "./contract";
import { sql } from "./db";
import { currentTripId, currentUser } from "./trip-context";

export type ImportObservation = {
  originals: Map<string, ImportItem[]>;
  reused: Set<number>;
  replay?: boolean;
};

// A preview id supplied by a client is not evidence. Check the existing
// classification ledger scoped to this actor, trip and retention window.
// Run after commit/rollback so an observation failure cannot undo a save.
export async function observeReview(input: { documentIds: string[]; items: ImportItem[] },
  observation: ImportObservation, failure?: { error: unknown }) {
  if (!isAiPilotActive()) return;
  const { documentIds, items } = input;
  const manual = documentIds.some(id => id.startsWith("preview:"));
  const key = (id: string) => manual ? id.split(":")[1] : id;
  const ids = [...new Set(documentIds.map(key))];
  const column = manual ? "trace_id" : "document_id";
  const rows = await sql<{ id: string; source: string; offered: {kind: string; event: boolean}[] }>(
    `select distinct on (${column}) ${column} as id, details->>'source' as source, details->'items' as offered
     from document_audit where trip_id=$1 and actor_id=$2 and event='classified'
       and recorded_at >= now() - interval '14 days' and (document_id is null)=$4
       and ${column} = any($3::text[]) order by ${column}, seq desc`,
    [currentTripId(), currentUser().id, ids, manual],
  );
  for (const { id, source, offered } of rows) {
    if (source !== "llm") continue;
    const feature = manual ? "import" : "document";
    if (failure || observation.replay) {
      recordAiOutcome(feature, failure ? failureStatus(failure.error) : "skipped",
        { reviewed: true, duplicate: !!observation.replay, committed: false }, id);
      continue;
    }
    const indexes = items.flatMap((item, i) => (item.sourceDocumentId
      ? key(item.sourceDocumentId) === id : ids.length === 1) ? [i] : []);
    const selected = indexes.map(i => items[i]!);
    const reused = indexes.filter(i => observation.reused.has(i)).length;
    const original = observation.originals.get(id);
    // Direct previews are ephemeral. Only kind and event classifications
    // are retained. Don't infer a field edit from a skipped proposal.
    const available = offered.map(o => o.kind + ":" + o.event);
    const categoryChanged = selected.some(i => {
      const index = available.indexOf(i.kind + ":" + (i.category === "events"));
      if (index < 0) return true;
      available.splice(index, 1);
      return false;
    });
    recordAiOutcome(feature, "ok", {
      reviewed: true, committed: true, selected: selected.length, saved: selected.length,
      created: selected.length - reused, reused,
      ...(original ? reviewChanges(original, selected) :
        { categoryChanged, skipped: Math.max(0, offered.length - selected.length) }),
    }, id);
  }
}
