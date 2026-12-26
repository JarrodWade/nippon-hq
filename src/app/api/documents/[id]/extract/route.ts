import { extractTripDocuments, scheduleDocumentExtraction } from "@/lib/document-extract";
import { error, json, readJson, withTrip } from "@/lib/http";
import { currentTrip } from "@/lib/trip-context";
import { getTripDocument, listTripDocuments, requeueDocumentForExtraction } from "@/lib/trip-documents";

export const maxDuration = 300;

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const { id } = await ctx.params;
    let background = false;
    try {
      const contentType = request.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const body = (await readJson(request)) as { background?: unknown };
        background = body.background === true;
      }
    } catch {
      background = false;
    }

    const requeued = await requeueDocumentForExtraction(id);
    if (!requeued) return error("Document not found", 404);

    const scope = currentTrip();
    if (background && process.env.VITEST !== "true") {
      scheduleDocumentExtraction(scope, [id], {
        sessionHash: session.tokenHash,
        userId: session.member.id,
      });
      return json({
        ok: true,
        extracting: true,
        document: requeued,
        documents: await listTripDocuments(),
      });
    }

    await extractTripDocuments(scope, [id], {
      sessionHash: session.tokenHash,
      userId: session.member.id,
      force: true,
    });
    const updated = await getTripDocument(id);
    return json({
      ok: true,
      extracting: false,
      document: updated ?? requeued,
      documents: await listTripDocuments(),
    });
  });
}
