import { describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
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
      items: { kind: string }[];
      demo: boolean;
      documents: { name: string; status: string }[];
    };
    expect(body.demo).toBe(true);
    expect(body.items.map((item) => item.kind)).toEqual(["hotel", "flight"]);
    expect(body.documents).toHaveLength(4);
    expect(body.documents.every((doc) => doc.status === "kept")).toBe(true);
  });

  it("does not keep a screenshot in Documents when review cannot read it", async () => {
    const cookie = await openTestSession("Jarrod");
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const before = await bootstrap(
        new Request("http://local/api/bootstrap", {
          headers: { cookie, "x-nippon-trip": "trip-nippon-v3" },
        }),
      );
      const beforeCount = ((await before.json()) as { documents: unknown[] }).documents.length;
      const form = new FormData();
      form.set("image", new File([JPEG], "andaz.jpg", { type: "image/jpeg" }));
      const response = await importPreview(
        new Request("http://local/api/import", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
          body: form,
        }),
      );
      expect(response.status).toBe(400);
      const after = await bootstrap(
        new Request("http://local/api/bootstrap", {
          headers: { cookie, "x-nippon-trip": "trip-nippon-v3" },
        }),
      );
      const afterCount = ((await after.json()) as { documents: unknown[] }).documents.length;
      expect(afterCount).toBe(beforeCount);
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("still accepts a single screenshot field", async () => {
    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.set("text", "Hotel: Park Hyatt Tokyo");
    form.set("image", new File([JPEG], "booking.jpg", { type: "image/jpeg" }));
    const response = await importPreview(
      new Request("http://local/api/import", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(response.status).not.toBe(400);
  });
});
