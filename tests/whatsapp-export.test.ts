import { afterEach, describe, expect, it, vi } from "vitest";
import { previewImport } from "../src/lib/import-plan";
import { cleanWhatsAppExport, looksLikeWhatsAppExport } from "../src/lib/whatsapp-export";

afterEach(() => vi.unstubAllEnvs());

const androidExport = [
  "12/23/26, 1:04 AM - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.",
  "12/23/26, 1:05 AM - Jarrod created group \"Nippon V3\"",
  "12/23/26, 1:06 AM - Jarrod: Hotel: Park Hyatt Tokyo",
  "2027-05-12 to 2027-05-15",
  "12/23/26, 1:07 AM - Joel: NH 61 HND CTS",
  "12/23/26, 1:08 AM - Robby: <Media omitted>",
  "12/23/26, 1:09 AM - Sam: TeamLab Planets in Tokyo",
].join("\n");

describe("WhatsApp export cleaning", () => {
  it("keeps trip lines and drops encryption, media, and group notices", () => {
    const cleaned = cleanWhatsAppExport(androidExport);
    expect(cleaned).toContain("Hotel: Park Hyatt Tokyo");
    expect(cleaned).not.toMatch(/Jarrod|Joel|Sam|12\/23\/26/);
    expect(cleaned).toContain("2027-05-12 to 2027-05-15");
    expect(cleaned).toContain("NH 61 HND CTS");
    expect(cleaned).toContain("TeamLab Planets in Tokyo");
    expect(cleaned).not.toMatch(/end-to-end encrypted|created group|Media omitted/i);
    expect(looksLikeWhatsAppExport("Departure\nTPE\n2026-03-06 14:40 PM\nArrival\nKIX\n2026-03-06 17:55 PM")).toBe(false);
  });
});

describe("import preview from a WhatsApp export", () => {
  it("previews a hotel and flight after cleaning the chat", async () => {
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const preview = await previewImport({
        text: androidExport,
        imageDataUrl: null,
        sessionHash: "test",
      });
      expect(preview.whatsapp).toBe(true);
      expect(preview.demo).toBe(true);
      expect(preview.items.map((item) => item.kind)).toEqual(["hotel", "flight"]);
      expect(preview.items[0]?.title).toContain("Park Hyatt Tokyo");
      expect(preview.items[1]).toMatchObject({ fromPlace: "HND", toPlace: "CTS", flightNumber: "61" });
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });
});

it("does not turn unrecognized WhatsApp conversation into a shared backlog note", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const preview = await previewImport({
    text: "12/23/26, 1:06 AM - PrivateSender: private-synthetic-message",
    sessionHash: "test",
  });
  expect(preview.whatsapp).toBe(true);
  expect(preview.items).toEqual([]);
});
