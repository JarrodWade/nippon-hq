import { ZodError } from "zod";
import { error, issue, json, readJson, withTrip } from "@/lib/http";
import { importSaveSchema, saveImport } from "@/lib/import-save";

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    try {
      return json(await saveImport(importSaveSchema.parse(await readJson(request))));
    } catch (err) {
      if (err instanceof ZodError) return error(issue(err), 400);
      throw err;
    }
  });
}
