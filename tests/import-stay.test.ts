import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "../src/lib/db";
import { previewImport } from "../src/lib/import-plan";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

const ANDAZ_LAYOUT = [
  "Upcoming Stay Details",
  "Andaz Tokyo Toranomon Hills",
  "Toranomon Hills Mori Tower, 1-23-4 Toranomon, Minato-ku, Tokyo 105-0001",
  "+81 3-6830-1234",
  "Confirmation# 40023B35159572",
  "Check-in",
  "Sun, Feb 21",
  "Checkout",
  "Tue, Feb 23",
].join("\n");

describe("hotel stay import", () => {
  beforeAll(async () => {
    await sql("update cities set start_date = $1, day_count = 4 where name = $2", ["2027-05-08", "Sapporo"]);
    await sql("update cities set start_date = $1, day_count = 5 where name = $2", ["2027-05-12", "Tokyo"]);
  });

  it("fills check-in and checkout from a stay screenshot text layout with no year", async () => {
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const preview = await previewImport({
        text: ANDAZ_LAYOUT,
        imageDataUrl: null,
        sessionHash: "import-stay-andaz",
      });
      expect(preview.demo).toBe(true);
      expect(preview.items).toHaveLength(1);
      expect(preview.items[0]).toMatchObject({
        kind: "hotel",
        title: "Andaz Tokyo Toranomon Hills",
        city: "Tokyo",
        checkIn: "2027-02-21",
        checkOut: "2027-02-23",
      });
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("keeps screenshot stay dates when the assistant returns them as shown", async () => {
    const stub = await listen((_req, res) => {
      json(
        res,
        200,
        completed([
          messageOutput(
            JSON.stringify({
              items: [
                {
                  kind: "hotel",
                  title: "Andaz Tokyo Toranomon Hills",
                  city: "Tokyo",
                  notes: "",
                  url: null,
                  checkIn: "Sun, Feb 21",
                  checkOut: "Tue, Feb 23",
                  category: null,
                  area: null,
                  airline: null,
                  flightNumber: null,
                  fromPlace: null,
                  toPlace: null,
                  departAt: null,
                  arriveAt: null,
                  confirmation: "40023B35159572",
                  travelers: null,
                },
              ],
            }),
          ),
        ]),
      );
    });
    const previousKey = process.env.XAI_API_KEY;
    const previousBase = process.env.XAI_BASE_URL;
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    try {
      const preview = await previewImport({
        text: "",
        imageDataUrls: ["data:image/jpeg;base64,/9j/2w=="],
        sessionHash: "import-stay-andaz-llm",
      });
      expect(preview.demo).toBe(false);
      expect(preview.items[0]).toMatchObject({
        kind: "hotel",
        title: "Andaz Tokyo Toranomon Hills",
        checkIn: "2027-02-21",
        checkOut: "2027-02-23",
      });
    } finally {
      await closeServer(stub.server);
      if (previousKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previousKey;
      if (previousBase === undefined) delete process.env.XAI_BASE_URL;
      else process.env.XAI_BASE_URL = previousBase;
    }
  });
});
