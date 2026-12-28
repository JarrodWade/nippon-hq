import { hasPlanOutline } from "./import-outline";
import { officeMime } from "./office";
import { audit } from "./document-audit";
import type { Actor } from "./changes";
import type { TripDocument, TripFolderDocument } from "./contract";
import { DOCUMENT_MAX } from "./documents";
import { matchTripDocument, isItemMatch, type DocumentMatch } from "./document-match";
import { extractPdfTextAsync } from "./pdf-text";
import { listFlights, updateFlight } from "./flights";
import { getTrip, listCities, listIdeas, listStays, updateIdea, updateStay } from "./plan";
import { getImage } from "./store";
import { listTrains, updateTrain } from "./trains";
import { currentTripId } from "./trip-context";
import { getTripDocument, updateTripDocument } from "./trip-documents";

export type CreatedAttachmentTarget = {
  kind: "stay" | "flight" | "train" | "idea";
  id: string;
  label: string;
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

function withFile(documents: TripDocument[], file: TripDocument): TripDocument[] {
  if (documents.some((doc) => doc.id === file.id)) return documents;
  if (documents.length >= DOCUMENT_MAX) return documents;
  return [...documents, file];
}

async function attachFileToItem(match: { kind: "stay" | "flight" | "train" | "idea"; id: string }, file: TripDocument, actor: Actor): Promise<void> {
  if (match.kind === "stay") {
    const stay = (await listStays()).find((row) => row.id === match.id);
    if (!stay) return;
    await updateStay(stay.id, { documents: withFile(stay.documents, file) }, actor);
    return;
  }
  if (match.kind === "flight") {
    const flight = (await listFlights()).find((row) => row.id === match.id);
    if (!flight) return;
    await updateFlight(flight.id, { documents: withFile(flight.documents, file) }, actor);
    return;
  }
  if (match.kind === "train") {
    const train = (await listTrains()).find((row) => row.id === match.id);
    if (!train) return;
    await updateTrain(train.id, { documents: withFile(train.documents, file) }, actor);
    return;
  }
  if (match.kind === "idea") {
    const idea = (await listIdeas(null)).find((row) => row.id === match.id);
    if (!idea) return;
    await updateIdea(idea.id, { documents: withFile(idea.documents, file) }, actor);
  }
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

  // Attach file bytes/reference to every created item when the document has an image/PDF id.
  if (doc.imageId) {
    const file: TripDocument = { id: doc.imageId, name: doc.name, mime: doc.mime };
    for (const target of targets) {
      await attachFileToItem(target, file, actor);
    }
  }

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

  if (isItemMatch(match) && doc.imageId) {
    await attachFileToItem(match, { id: doc.imageId, name: doc.name, mime: doc.mime }, actor);
  }

  const kept = isItemMatch(match);
  return updateTripDocument(id, {
    status: kept ? "kept" : doc.status,
    category: match.kind === "stay" ? "stay" : match.kind === "flight" ? "flight" : match.kind === "train" ? "train" : match.kind === "idea" ? "activity" : doc.category,
    attachedKind: match.kind,
    attachedId: match.id,
    attachedLabel: match.label,
  });
}
