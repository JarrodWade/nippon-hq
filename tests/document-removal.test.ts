import { describe, expect, it } from "vitest";
import { DELETE } from "../src/app/api/documents/[id]/route";
import { GET } from "../src/app/api/images/[id]/route";
import { undoChange } from "../src/lib/changes";
import { sql } from "../src/lib/db";
import { createStay, listCities, listStays, updateStay } from "../src/lib/plan";
import { getImage, insertMessage } from "../src/lib/store";
import { addTripFile, deleteTripDocument } from "../src/lib/trip-documents";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

const file = { bytes: Buffer.from("%PDF-1.4"), name: "ticket.pdf", mime: "application/pdf" };
const actor = { via: "app", name: "Traveler" } as const;

function readImage(id: string, cookie: string) {
  return GET(new Request(`http://local/api/images/${id}`, { headers: readHeaders(cookie) }), {
    params: Promise.resolve({ id }),
  });
}

function quotas() {
  return sql("select count(*) as total, count(*) filter (where trip_id = $1) as trip from images", [TEST_TRIP]);
}

describe("folder file removal", () => {
  it("revokes the URL for trip members and releases both image quotas", async () => {
    const other = await openTestSession("Joel");
    const cookie = await openTestSession("Jarrod");
    const before = await quotas();
    const { id, imageId } = await addTripFile(file);
    expect((await readImage(imageId!, other)).status).toBe(404);
    const opened = await readImage(imageId!, cookie);
    expect(opened.status).toBe(200);
    expect(opened.headers.get("cache-control")).toBe("private, no-store");
    const removed = await DELETE(
      new Request(`http://local/api/documents/${id}`, { method: "DELETE", headers: mutateHeaders(cookie) }),
      { params: Promise.resolve({ id }) },
    );
    expect(removed.status).toBe(200);
    expect((await readImage(imageId!, cookie)).status).toBe(404);
    expect(await getImage(imageId!)).toBeNull();
    expect(await quotas()).toEqual(before);
  });

});
