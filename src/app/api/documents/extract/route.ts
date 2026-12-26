import { extractTripDocuments, scheduleDocumentExtraction } from "@/lib/document-extract";
import { error, json, readJson, withTrip } from "@/lib/http";
import { currentTrip } from "@/lib/trip-context";
import { listDocumentsNeedingExtraction, listTripDocuments } from "@/lib/trip-documents";

export const maxDuration = 300;

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    let body: { documentIds?: unknown; force?: unknown; background?: unknown } = {};
    try {
      const contentType = request.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        body = (await readJson(request)) as typeof body;
      }
    } catch {
      body = {};
    }

    const documentIds = Array.isArray(body.documentIds)
      ? body.documentIds
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim())
      : undefined;
    const force = body.force === true;
    const background = body.background === true;
    const scope = currentTrip();

    if (background && process.env.VITEST !== "true") {
      const targetIds =
        documentIds && documentIds.length > 0
          ? documentIds
          : (await listDocumentsNeedingExtraction()).map((doc) => doc.id);
      if (targetIds.length > 0) {
        scheduleDocumentExtraction(scope, targetIds, {
          sessionHash: session.tokenHash,
          userId: session.member.id,
        });
      }
      return json({
        ok: true,
        extracting: targetIds.length > 0,
        queuedCount: targetIds.length,
        documents: await listTripDocuments(),
      });
    }

    const extracted = await extractTripDocuments(scope, documentIds, {
      sessionHash: session.tokenHash,
      userId: session.member.id,
      force,
    });
    return json({
      ok: true,
      extractedCount: extracted.length,
      documents: await listTripDocuments(),
    });
  });
}
