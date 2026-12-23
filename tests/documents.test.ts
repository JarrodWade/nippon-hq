import { describe, expect, it } from "vitest";
import { POST as upload } from "../src/app/api/images/route";
import { documentsFromInput, parseDocuments } from "../src/lib/documents";
import { assertDocument, sniffPdf } from "../src/lib/photos";
import { openTestSession } from "./helpers";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00]);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

describe("trip documents", () => {
  it("reads stored files and falls back to a single confirmation photo", () => {
    expect(parseDocuments([{ id: "a", name: "one.jpg", mime: "image/jpeg" }])).toEqual([
      { id: "a", name: "one.jpg", mime: "image/jpeg" },
    ]);
    expect(parseDocuments([], "img-old")).toEqual([
      { id: "img-old", name: "Confirmation photo", mime: "image/jpeg" },
    ]);
    expect(documentsFromInput(undefined, "img-old")[0]?.id).toBe("img-old");
  });

  it("accepts JPEG photos and PDF documents", () => {
    expect(assertDocument(JPEG)).toBe("image/jpeg");
    expect(sniffPdf(PDF)).toBe(true);
    expect(assertDocument(PDF)).toBe("application/pdf");
  });

  it("uploads several files in one request", async () => {
    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.append("image", new File([JPEG], "booking-1.jpg", { type: "image/jpeg" }));
    form.append("image", new File([JPEG], "booking-2.jpg", { type: "image/jpeg" }));
    form.append("file", new File([PDF], "folio.pdf", { type: "application/pdf" }));
    const uploaded = await upload(
      new Request("http://local/api/images", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(uploaded.status).toBe(200);
    const body = (await uploaded.json()) as { id: string; files: { id: string; name: string; mime: string }[] };
    expect(body.files).toHaveLength(3);
    expect(body.files.map((file) => file.name)).toEqual(["booking-1.jpg", "booking-2.jpg", "folio.pdf"]);
    expect(body.id).toBe(body.files[0]?.id);
  });

  it("still uploads a single confirmation photo", async () => {
    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.set("image", new File([JPEG], "hotel.jpg", { type: "image/jpeg" }));
    const uploaded = await upload(
      new Request("http://local/api/images", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(uploaded.status).toBe(200);
    const body = (await uploaded.json()) as { id: string };
    expect(body.id).toBeTruthy();
  });
});
