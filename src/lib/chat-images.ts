import type { Query } from "./db";
import { parseDocuments } from "./documents";
import { currentTripId } from "./trip-context";

/** Sharing a photo requires a separate upload in the trip editor. Never
 * promote a private chat image by copying its identifier into a plan row. */
export async function assertShareableImages(q: Query, patch: Record<string, unknown>) {
  const ids = parseDocuments(patch.documents).map(d => d.id);
  if (typeof patch.confirmation_image_id === "string") ids.push(patch.confirmation_image_id);
  if (!ids.length) return;
  const denied = await q(
    "select id from images where id = any($1::text[]) and (private_chat or trip_id <> $2) limit 1",
    [ids, currentTripId()],
  );
  if (denied.length) throw Object.assign(new Error("Upload this file in the trip editor to share it."), { status: 400 });
}
