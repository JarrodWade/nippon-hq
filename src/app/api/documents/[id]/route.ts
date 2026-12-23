import { error, json, readJson, withTrip } from "@/lib/http";
import { deleteTripDocument, getTripDocument, setTripDocumentStatus } from "@/lib/trip-documents";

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
    const body = (await readJson(request)) as { status?: unknown };
    const status = body.status === "kept" || body.status === "placed" || body.status === "waiting" ? body.status : null;
    if (!status) return error("Choose kept, placed, or waiting", 400);
    const document = await setTripDocumentStatus(id, status);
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
