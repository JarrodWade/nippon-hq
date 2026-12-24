import { isDocumentCategory } from "@/lib/document-category";
import { error, json, readJson, withTrip } from "@/lib/http";
import { deleteTripDocument, getTripDocument, updateTripDocument } from "@/lib/trip-documents";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, {}, async () => {
    const { id } = await ctx.params;
    const document = await getTripDocument(id);
    if (!document) return error("Document not found", 404);
    return json({ document });
  });
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const { id } = await ctx.params;
    const body = (await readJson(request)) as { status?: unknown; category?: unknown };
    const status = body.status === "kept" || body.status === "placed" || body.status === "waiting" ? body.status : undefined;
    const category =
      body.category === null ? null : isDocumentCategory(body.category) ? body.category : undefined;
    if (body.status !== undefined && !status) return error("Choose kept, placed, or waiting", 400);
    if (body.category !== undefined && category === undefined) return error("Choose Stay, Flight, Train, or Activity", 400);
    if (status === undefined && category === undefined) return error("Choose kept, placed, or waiting", 400);
    const document = await updateTripDocument(id, { status, category });
    if (!document) return error("Document not found", 404);
    return json({ document });
  });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const { id } = await ctx.params;
    if (!(await deleteTripDocument(id))) return error("Document not found", 404);
    return json({ ok: true });
  });
}
