import { error, withTrip } from "@/lib/http";
import { getVisitJapanQrBytes } from "@/lib/visit-japan";
import type { VisitJapanQrKind } from "@/lib/visit-japan-prep";

function parseKind(raw: string | null): VisitJapanQrKind | null {
  if (raw == null || raw === "") return "entry";
  if (raw === "entry" || raw === "taxfree") return raw;
  return null;
}

export async function GET(request: Request) {
  return withTrip(request, {}, async session => {
    const owner = request.headers.get("x-offline-owner");
    if (owner && owner !== session.member?.id) return error("Locked", 401);
    const kind = parseKind(new URL(request.url).searchParams.get("kind"));
    if (!kind) {
      return error("Invalid QR kind. Use 'entry' or 'taxfree'", 400);
    }
    const found = await getVisitJapanQrBytes(kind);
    if (!found) {
      return error("QR code not found", 404);
    }
    return new Response(new Uint8Array(found.bytes), {
      headers: {
        "content-type": found.mime,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      },
    });
  });
}
