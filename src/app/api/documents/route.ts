import { error, json, readJson, withTrip } from "@/lib/http";
import { looksLikeEmailFile } from "@/lib/email-text";
import { assertDocument } from "@/lib/photos";
import { addTripEmail, addTripFile, listTripDocuments } from "@/lib/trip-documents";

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json({ documents: await listTripDocuments() }));
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const type = request.headers.get("content-type") ?? "";
    if (type.includes("application/json")) {
      const body = (await readJson(request)) as { text?: unknown; name?: unknown };
      const text = typeof body.text === "string" ? body.text : "";
      const name = typeof body.name === "string" ? body.name : undefined;
      return json({ document: await addTripEmail({ text, name }) });
    }
    const form = await request.formData();
    const pasted = String(form.get("text") ?? "").trim();
    if (pasted && ![...form.values()].some((value) => value instanceof File && value.size > 0)) {
      return json({ document: await addTripEmail({ text: pasted, name: String(form.get("name") ?? "") || undefined }) });
    }
    const files = [...form.values()].filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length > 12) return error("Add up to 12 files at a time", 400);
    const saved = [];
    for (const value of files) {
      const bytes = Buffer.from(await value.arrayBuffer());
      const filename = value.name?.trim() || "Document";
      if (looksLikeEmailFile(filename, value.type)) {
        saved.push(await addTripEmail({ text: bytes.toString("utf8"), filename, name: filename }));
        continue;
      }
      const mime = assertDocument(bytes);
      saved.push(
        await addTripFile({
          bytes,
          mime,
          name: filename || (mime === "application/pdf" ? "Document.pdf" : "Photo"),
        }),
      );
    }
    if (saved.length === 0) return error("Add a PDF, photo, or email", 400);
    return json({ document: saved[0], documents: saved });
  });
}
