import { expect, it, vi } from "vitest";
import { POST } from "../src/app/api/documents/route";
import * as changes from "../src/lib/changes";
import { sql } from "../src/lib/db";
import * as attachments from "../src/lib/document-attach";
import { addTripEmail, listTripDocuments, setTripDocumentStatus } from "../src/lib/trip-documents";
import * as documents from "../src/lib/trip-documents";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

function upload(cookie: string, names: string[]) {
  const body = new FormData();
  for (const name of names) {
    body.append("file", new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type: "image/jpeg" }));
  }
  return POST(new Request("http://local/api/documents", {
    method: "POST",
    headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" },
    body,
  }));
}

async function savedNames(names: string[]) {
  const docs = (await listTripDocuments()).filter((doc) => names.includes(doc.name));
  const images = await sql<{ filename: string }>(
    "select filename from images where trip_id = $1 and filename = any($2::text[])",
    [TEST_TRIP, names],
  );
  return { documents: docs.map((doc) => doc.name).sort(), images: images.map((image) => image.filename).sort() };
}

it("rolls back files if matching fails after insertion and accepts a clean retry", async () => {
  const cookie = await openTestSession();
  const names = ["batch-a.jpg", "batch-b.jpg"];
  const attach = attachments.attachTripDocumentIfClear;
  const spy = vi.spyOn(attachments, "attachTripDocumentIfClear")
    .mockImplementationOnce(attach)
    .mockRejectedValueOnce(Object.assign(new Error("Matching failed"), { status: 409 }));
  try {
    expect((await upload(cookie, names)).status).toBe(409);
    expect(await savedNames(names)).toEqual({ documents: [], images: [] });
  } finally {
    spy.mockRestore();
  }
  expect((await upload(cookie, names)).status).toBe(200);
  expect(await savedNames(names)).toEqual({ documents: names, images: names });
});

