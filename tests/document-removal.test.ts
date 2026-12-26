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
    const cookie = await openTestSession("Joel");
    const before = await quotas();
    const { id, imageId } = await addTripFile(file);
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

  it("preserves active plan attachments and bytes needed only for Undo", async () => {
    const live = await addTripFile(file);
    const historical = await addTripFile(file);
    const documents = [live, historical].map(({ imageId, name, mime }) => ({ id: imageId!, name, mime }));
    const { value: stay } = await createStay(
      { cityId: (await listCities())[0]!.id, name: "Removal test", documents },
      actor,
    );
    const detached = await updateStay(stay.id, { documents: documents.slice(0, 1) }, actor);
    expect(await deleteTripDocument(live.id)).toBe(true);
    expect(await deleteTripDocument(historical.id)).toBe(true);
    expect((await getImage(live.imageId!))?.bytes).toEqual(file.bytes);
    await undoChange(detached!.changeId!, actor.name);
    expect((await listStays()).find((row) => row.id === stay.id)?.documents).toEqual(documents);
    expect((await getImage(historical.imageId!))?.bytes).toEqual(file.bytes);
  });

  it("reclaims shared bytes only after the last folder link is removed", async () => {
    const { id, imageId } = await addTripFile(file);
    await sql(
      `insert into trip_documents (id, trip_id, image_id, name, mime, kind, status)
       select $2, trip_id, image_id, name, mime, kind, status from trip_documents where id = $1`,
      [id, `${id}-copy`],
    );
    expect(await deleteTripDocument(id)).toBe(true);
    expect((await getImage(imageId!))?.bytes).toEqual(file.bytes);
    expect(await deleteTripDocument(`${id}-copy`)).toBe(true);
    expect(await getImage(imageId!)).toBeNull();
  });

  it("retains a private chat link without leaving folder access to other members", async () => {
    const { id, imageId } = await addTripFile(file);
    await insertMessage({ role: "user", authorId: "m-jarrod", text: "Ticket", imageId });
    expect(await deleteTripDocument(id)).toBe(true);
    expect((await readImage(imageId!, await openTestSession("Jarrod"))).status).toBe(200);
    expect((await readImage(imageId!, await openTestSession("Joel"))).status).toBe(404);
  });
});
