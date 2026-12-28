import type { Query } from "./db";
import { parseDocuments } from "./documents";
import { currentTripId, currentUser } from "./trip-context";

// A pending upload may enter one privacy domain only. Never promote a chat
// image, an imported original or a ticket to a shared attachment by ID.
export async function assertShareableImages(q: Query, patch: Record<string, unknown>, scope: "shared" | "booking" = "shared") {
  const ids = new Set(parseDocuments(patch.documents).map(d => d.id));
  if (typeof patch.confirmation_image_id === "string") ids.add(patch.confirmation_image_id);
  if (!ids.size) return;
  const allowed = await q(
    `update images set file_scope=$4 where id=any($1::text[]) and trip_id=$2 and not private_chat
      and ((uploaded_by=$3 and file_scope in ('pending',$4)) or (file_scope='shared' and $4='shared'))
      returning id`,
    [[...ids], currentTripId(), currentUser().id, scope],
  );
  if (allowed.length !== ids.size) throw Object.assign(new Error("Upload this file in the trip editor to share it."), { status: 400 });
}
