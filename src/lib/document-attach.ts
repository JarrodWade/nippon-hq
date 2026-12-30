import { hasPlanOutline } from "./import-outline";
import { officeMime } from "./office";
import { audit } from "./document-audit";
import type { Actor } from "./changes";
import type { TripFolderDocument } from "./contract";
import { sql } from "./db";
import { matchTripDocument, isItemMatch, type DocumentMatch } from "./document-match";
import { extractPdfTextAsync } from "./pdf-text";
import { listFlights } from "./flights";
import { getTrip, listCities, listIdeas, listStays } from "./plan";
import { getImage } from "./store";
import { listTrains } from "./trains";
import { currentTripId, currentUser } from "./trip-context";
import { getTripDocument, updateTripDocument } from "./trip-documents";

export type CreatedAttachmentTarget = {
  kind: "stay" | "flight" | "train" | "idea";
  id: string;
  label: string;
  reservationId?: string;
  confirmation?: string;
};

async function documentText(doc: TripFolderDocument): Promise<string> {
  const parts = [doc.name, doc.body];
  if (doc.kind === "file" && doc.mime === "application/pdf" && doc.imageId) {
    const image = await getImage(doc.imageId);
    if (image && image.tripId === currentTripId()) {
      const extracted = await extractPdfTextAsync(image.bytes);
      if (extracted) parts.push(extracted);
    }
  }
  return parts.filter(Boolean).join("\n");
}

async function linkOriginal(id: string, targets: CreatedAttachmentTarget[], append = false) {
  const refs = targets.map(({kind,id,reservationId}) => ({kind,id,reservationId}));
  await sql(`update trip_documents set attachment_targets=case when $5 then
               (select jsonb_agg(distinct ref) from jsonb_array_elements(coalesce(attachment_targets, '[]'::jsonb) || $4::jsonb) ref)
             else $4::jsonb end
             where id=$1 and trip_id=$2 and created_by=$3 and deleted_at is null`,
    [id,currentTripId(),currentUser().id,JSON.stringify(refs),append]);
}

/**
 * Directly attach a document to the itinerary item(s) created from it during saveImport.
 * Handles both single items (stay, idea, flight) and multi-leg flight confirmations (e.g. HX3780).
 */
export async function attachDocumentToCreatedTargets(
  id: string,
  targets: CreatedAttachmentTarget[],
  actor: Actor,
): Promise<TripFolderDocument | null> {
  const doc = await getTripDocument(id);
  if (!doc || targets.length === 0) return doc;

  await linkOriginal(id, targets, doc.status === "waiting" && !!doc.attachedId);

  const first = targets[0]!;
  let attachedKind: TripFolderDocument["attachedKind"] = first.kind;
  let attachedId: string | null = first.id;
  let attachedLabel: string | null = first.label;

  if (targets.length > 1 && targets.every((t) => t.kind === "flight")) {
    const confirmation = first.confirmation?.trim();
    attachedKind = "flight";
    attachedId = first.id;
    attachedLabel = confirmation ? `${confirmation} (${targets.length} flights)` : `${targets.length} flights`;
  } else if (targets.length > 1) {
    attachedLabel = `${first.label} (+${targets.length - 1})`;
  }

  const category =
    attachedKind === "stay" ? "stay" : attachedKind === "flight" ? "flight" : attachedKind === "train" ? "train" : attachedKind === "idea" ? "activity" : doc.category;

  return updateTripDocument(id, {
    category,
    attachedKind,
    attachedId,
    attachedLabel,
  });
}

/** Keep the file in Documents. Attach it when one existing trip item is a clear match. */
export async function attachTripDocumentIfClear(id: string, actor: Actor): Promise<TripFolderDocument | null> {
  const doc = await getTripDocument(id);
  if (!doc) return null;
  // A filename alone cannot account for all the plans in a workbook or document.
  const text = await documentText(doc);
  if (officeMime(doc.name, doc.mime) || hasPlanOutline(text)) {
    await audit(id, "unmatched");
    return doc;
  }
  const match = matchTripDocument(text, {
    cities: await listCities(),
    trip: await getTrip(),
    trains: await listTrains(),
    stays: await listStays(),
    flights: await listFlights(),
    ideas: await listIdeas(null),
  });
  if (!match) {
    await audit(id, "unmatched");
    return doc;
  }

  if (isItemMatch(match)) await linkOriginal(id,[match]);

  const kept = isItemMatch(match);
  return updateTripDocument(id, {
    status: kept ? "kept" : doc.status,
    category: match.kind === "stay" ? "stay" : match.kind === "flight" ? "flight" : match.kind === "train" ? "train" : match.kind === "idea" ? "activity" : doc.category,
    attachedKind: match.kind,
    attachedId: match.id,
    attachedLabel: match.label,
  });
}
