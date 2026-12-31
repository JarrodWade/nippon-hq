import { hasPlanOutline } from "./import-outline";
import { officeMime } from "./office";
import { audit } from "./document-audit";
import type { Actor } from "./changes";
import type { TripFolderDocument } from "./contract";
import { linkOriginal } from "./document-links";
import { matchTripDocument, isItemMatch } from "./document-match";
import { extractPdfTextAsync } from "./pdf-text";
import { listFlights } from "./flights";
import { getTrip, listCities, listIdeas, listStays } from "./plan";
import { getImage } from "./store";
import { listTrains } from "./trains";
import { currentTripId } from "./trip-context";
import { getTripDocument, updateTripDocument } from "./trip-documents";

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
