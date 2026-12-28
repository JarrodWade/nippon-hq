import { legacyOffice, officeMime, OFFICE_HELP } from "./office";
import { extractOfficeText } from "./office-text";
import { assertDocument } from "./photos";

// Apply identical validation at preview and when originals are explicitly shared.
export async function readImportFile(file: File) {
  const mime = officeMime(file.name, file.type);
  if (legacyOffice(file.name, file.type) || file.size > 8 * 1024 ** 2 && mime)
    throw Object.assign(new Error(OFFICE_HELP), { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (mime) return { bytes, mime, text: await extractOfficeText(bytes, mime) };
  return { bytes, mime: assertDocument(bytes), text: null };
}
