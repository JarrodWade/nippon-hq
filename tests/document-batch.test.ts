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

it.each(["json", "multipart"])("locks the plan before saving a %s paste to the folder", async (format) => {
  const cookie = await openTestSession();
  const form = new FormData();
  form.set("text", "Pasted itinerary");
  const lock = vi.spyOn(changes, "lockPlanChanges");
  const save = vi.spyOn(documents, "addTripEmail");
  try {
    const response = await POST(new Request("http://local/api/documents", {
      method: "POST",
      headers: format === "json" ? mutateHeaders(cookie) : { ...readHeaders(cookie), "sec-fetch-site": "same-origin" },
      body: format === "json" ? JSON.stringify(Object.fromEntries(form)) : form,
    }));
    expect(response.status).toBe(200);
    expect(lock).toHaveBeenCalledBefore(save);
  } finally {
    save.mockRestore();
    lock.mockRestore();
  }
});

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

it("rolls back both files with 19 waiting and saves each once after space is freed", async () => {
  const cookie = await openTestSession();
  const names = ["capacity-a.jpg", "capacity-b.jpg"];
  const waiting = (await listTripDocuments()).filter((doc) => doc.status === "waiting");
  while (waiting.length < 19) waiting.push(await addTripEmail({ text: "Waiting" }));

  expect((await upload(cookie, names)).status).toBe(429);
  expect(await savedNames(names)).toEqual({ documents: [], images: [] });

  await setTripDocumentStatus(waiting[0].id, "kept");
  const retry = await upload(cookie, names);
  expect(retry.status).toBe(200);
  expect(retry.headers.get("cache-control")).toBe("private, no-store");
  expect(await savedNames(names)).toEqual({ documents: names, images: names });
});
