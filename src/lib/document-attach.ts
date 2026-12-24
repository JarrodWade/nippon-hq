import type { Actor } from "./changes";
import type { TripDocument, TripFolderDocument } from "./contract";
import { DOCUMENT_MAX } from "./documents";
import { matchTripDocument, isItemMatch, type DocumentMatch } from "./document-match";
import { extractPdfText } from "./pdf-text";
import { listFlights, updateFlight } from "./flights";
import { listCities, listIdeas, listStays, updateIdea, updateStay } from "./plan";
import { getImage } from "./store";
import { currentTripId } from "./trip-context";
import { getTripDocument, updateTripDocument } from "./trip-documents";

async function documentText(doc: TripFolderDocument): Promise<string> {
  const parts = [doc.name, doc.body];
  if (doc.kind === "file" && doc.mime === "application/pdf" && doc.imageId) {
    const image = await getImage(doc.imageId);
    if (image && image.tripId === currentTripId()) {
      const extracted = extractPdfText(image.bytes);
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

async function attachFileToItem(match: DocumentMatch, file: TripDocument, actor: Actor): Promise<void> {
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
  if (match.kind === "idea") {
    const idea = (await listIdeas(null)).find((row) => row.id === match.id);
    if (!idea) return;
    await updateIdea(idea.id, { documents: withFile(idea.documents, file) }, actor);
  }
}

/** Keep the file in Documents. Attach it when one existing trip item is a clear match. */
export async function attachTripDocumentIfClear(id: string, actor: Actor): Promise<TripFolderDocument | null> {
  const doc = await getTripDocument(id);
  if (!doc) return null;
  const match = matchTripDocument(await documentText(doc), {
    cities: await listCities(),
    stays: await listStays(),
    flights: await listFlights(),
    ideas: await listIdeas(null),
  });
  if (!match) return doc;

  if (isItemMatch(match) && doc.imageId) {
    await attachFileToItem(match, { id: doc.imageId, name: doc.name, mime: doc.mime }, actor);
  }

  const kept = isItemMatch(match);
  return updateTripDocument(id, {
    status: kept ? "kept" : doc.status,
    category: match.kind === "stay" ? "stay" : match.kind === "flight" ? "flight" : match.kind === "idea" ? "activity" : doc.category,
    attachedKind: match.kind,
    attachedId: match.id,
    attachedLabel: match.label,
  });
}
