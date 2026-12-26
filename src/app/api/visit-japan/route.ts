import { error, json, withTrip } from "@/lib/http";
import { deleteVisitJapanQr, getVisitJapanPass, saveVisitJapanQr } from "@/lib/visit-japan";
import type { VisitJapanQrKind } from "@/lib/visit-japan-prep";

function parseKind(raw: FormDataEntryValue | string | null | undefined): VisitJapanQrKind | null {
  if (raw == null || raw === "") return "entry";
  if (raw === "entry" || raw === "taxfree") return raw;
  return null;
}

export async function GET(request: Request) {
  return withTrip(request, {}, async () => {
    return json(await getVisitJapanPass());
  });
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return error("Expected multipart form data", 400);
    }
    const kind = parseKind(form.get("kind"));
    if (!kind) {
      return error("Invalid QR kind. Use 'entry' or 'taxfree'", 400);
    }
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return error("QR image file is required", 400);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    return json(await saveVisitJapanQr(kind, bytes));
  });
}

export async function DELETE(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const kind = parseKind(new URL(request.url).searchParams.get("kind"));
    if (!kind) {
      return error("Invalid QR kind. Use 'entry' or 'taxfree'", 400);
    }
    return json(await deleteVisitJapanQr(kind));
  });
}
