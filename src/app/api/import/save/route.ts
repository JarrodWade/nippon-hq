import { ZodError } from "zod";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { importSaveSchema, saveImport } from "@/lib/import-save";

export const maxDuration = 300;

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    try {
      const form = request.headers.get("content-type")?.startsWith("multipart/form-data")
        ? await request.formData() : undefined;
      const payload = form?.get("review");
      if (form && typeof payload !== "string") return error("Missing review", 400);
      const input = await readJson(typeof payload === "string" ? new Request(request.url, { method: "POST", body: payload }) : request);
      return json(await saveImport(importSaveSchema.parse(input), form));
    } catch (err) {
      if (err instanceof ZodError) return error(issue(err), 400);
      throw err;
    }
  });
}
