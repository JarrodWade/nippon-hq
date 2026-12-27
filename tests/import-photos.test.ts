import { sql } from "../src/lib/db";
import { describe, expect, it } from "vitest";
import { POST as importPreview } from "../src/app/api/import/route";
import { openTestSession } from "./helpers";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00]);

describe("import photos", () => {
  it("accepts several photos in one import request", async () => {
    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.set("text", "Hotel: Park Hyatt Tokyo\nNH 61 HND CTS");
    form.append("image", new File([JPEG], "booking-1.jpg", { type: "image/jpeg" }));
    form.append("image", new File([JPEG], "booking-2.jpg", { type: "image/jpeg" }));
    form.append("image", new File([JPEG], "booking-3.jpg", { type: "image/jpeg" }));
    form.append("image", new File([JPEG], "booking-4.jpg", { type: "image/jpeg" }));
    const response = await importPreview(
      new Request("http://local/api/import", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { kind: string; sourceDocumentId: string }[];
      demo: boolean;
      documents: { id: string; kind: string; name: string; status: string }[];
    };
    expect(body.demo).toBe(true);
    expect(body.items.map((item) => item.kind)).toEqual(["hotel", "flight"]);
    expect(body.documents.filter(doc => doc.kind === "file")).toHaveLength(4);
    const pasted = body.documents.find(doc => doc.kind === "email");
    expect(pasted).toBeDefined();
    expect(body.items.map(i => i.sourceDocumentId)).toEqual([pasted!.id, pasted!.id]);
    const trail = await sql<{ trace_id: string; event: string }>("select * from document_audit order by seq");
    expect(new Set(trail.map((row) => row.trace_id)).size).toBe(1);
    expect(trail.map((row) => row.event)).toEqual([
      "preview_started", "classified", "selected", "review_offered",
    ]);
    expect(JSON.stringify(trail)).not.toMatch(/Hyatt|booking-|jpg|HND|base64/);
    expect(body.documents.every((doc) => doc.id.startsWith("preview:"))).toBe(true);
    expect(await sql("select id from trip_documents")).toHaveLength(0);
    expect(await sql("select id from images")).toHaveLength(0);
  });

});
