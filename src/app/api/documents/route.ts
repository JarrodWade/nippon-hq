import { legacyOffice, officeMime } from "@/lib/office";
import { readImportFile } from "@/lib/import-file";
import { lockPlanChanges } from "@/lib/changes";
import { transaction } from "@/lib/db";
import { attachTripDocumentIfClear } from "@/lib/document-attach";
import { scheduleDocumentExtraction } from "@/lib/document-extract";
import { looksLikeEmailFile } from "@/lib/email-text";
import { error, json, readJson, withTrip } from "@/lib/http";
import { assertFolderFile } from "@/lib/photos";
import { currentTrip } from "@/lib/trip-context";
import { addTripEmail, addTripFile, listTripDocuments } from "@/lib/trip-documents";

export const maxDuration = 300;

export async function GET(request: Request) {
  return withTrip(request, {}, async () => json({ documents: await listTripDocuments() }));
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const actor = { name: session.member.name, via: "app" as const };
    const scope = currentTrip();
    const kickOff = (docs: { id: string; status: string }[]) => {
      const waitingIds = docs.filter((doc) => doc.status === "waiting").map((doc) => doc.id);
      if (waitingIds.length > 0) {
        scheduleDocumentExtraction(scope, waitingIds, {
          sessionHash: session.tokenHash,
          userId: session.member!.id,
        });
      }
    };

    const savePasted = async (text: string, name?: string) => {
      const doc = await transaction(async () => {
        await lockPlanChanges();
        const saved = await addTripEmail({ text, name });
        return (await attachTripDocumentIfClear(saved.id, actor)) ?? saved;
      });
      kickOff([doc]);
      return json({ document: doc });
    };

    const type = request.headers.get("content-type") ?? "";
    if (type.includes("application/json")) {
      const body = (await readJson(request)) as { text?: unknown; name?: unknown };
      const text = typeof body.text === "string" ? body.text : "";
      const name = typeof body.name === "string" ? body.name : undefined;
      return savePasted(text, name);
    }
    const form = await request.formData();
    const pasted = String(form.get("text") ?? "").trim();
    const files = [...form.values()].filter((value): value is File => value instanceof File && value.size > 0);
    if (pasted && files.length === 0) return savePasted(pasted, String(form.get("name") ?? "") || undefined);
    if (files.length === 0) return error("Add a photo, PDF, Word file, or email", 400);
    if (files.length > 12) return error("Add up to 12 files at a time", 400);

    const inputs: Array<Parameters<typeof addTripFile>[0] | Parameters<typeof addTripEmail>[0]> = [];
    for (const value of files) {
      const name = value.name?.trim() || "Document";
      if (officeMime(name, value.type) || legacyOffice(name, value.type)) {
        const { bytes, mime } = await readImportFile(value);
        inputs.push({ bytes, mime, name });
        continue;
      }
      const bytes = Buffer.from(await value.arrayBuffer());
      inputs.push(looksLikeEmailFile(name, value.type)
        ? { text: bytes.toString("utf8"), filename: name, name }
        : { bytes, mime: assertFolderFile(bytes, name), name });
    }
    const saved = await transaction(async () => {
      // Automatic attachments can change the plan. Match the lock order in saveImport.
      await lockPlanChanges();
      const rows = [];
      for (const input of inputs) {
        const doc = "text" in input ? await addTripEmail(input) : await addTripFile(input);
        rows.push((await attachTripDocumentIfClear(doc.id, actor)) ?? doc);
      }
      return rows;
    });
    kickOff(saved);
    return json({ document: saved[0], documents: saved });
  });
}
