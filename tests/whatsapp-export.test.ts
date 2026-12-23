import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { previewImport } from "../src/lib/import-plan";
import {
  cleanWhatsAppExport,
  looksLikeWhatsAppExport,
  prepareImportText,
  readWhatsAppExportFile,
} from "../src/lib/whatsapp-export";

const androidExport = [
  "12/23/26, 1:04 AM - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.",
  "12/23/26, 1:05 AM - Jarrod created group \"Nippon V3\"",
  "12/23/26, 1:06 AM - Jarrod: Hotel: Park Hyatt Tokyo",
  "2027-05-12 to 2027-05-15",
  "12/23/26, 1:07 AM - Joel: NH 61 HND CTS",
  "12/23/26, 1:08 AM - Robby: <Media omitted>",
  "12/23/26, 1:09 AM - Sam: TeamLab Planets in Tokyo",
].join("\n");

const iphoneExport = [
  "[12/23/26, 1:06:02 AM] Jarrod: Hotel: Park Hyatt Tokyo",
  "\u200e[12/23/26, 1:07:11 AM] Joel: image omitted",
  "[12/23/26, 1:08:44 AM] Sam: Let's book TeamLab Planets",
].join("\n");

function zipWithChat(name: string, text: string, method: 0 | 8 = 8): Buffer {
  const raw = Buffer.from(text, "utf8");
  const payload = method === 8 ? deflateRawSync(raw) : raw;
  const filename = Buffer.from(name, "utf8");
  const crc = crc32(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(filename.length, 26);
  const localFull = Buffer.concat([local, filename, payload]);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(filename.length, 28);
  central.writeUInt32LE(0, 42);
  const centralFull = Buffer.concat([central, filename]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralFull.length, 12);
  eocd.writeUInt32LE(localFull.length, 16);
  return Buffer.concat([localFull, centralFull, eocd]);
}

describe("WhatsApp export cleaning", () => {
  it("detects Android and iPhone chat exports", () => {
    expect(looksLikeWhatsAppExport(androidExport)).toBe(true);
    expect(looksLikeWhatsAppExport(iphoneExport, "_chat.txt")).toBe(true);
    expect(looksLikeWhatsAppExport("Hotel: Park Hyatt Tokyo\nNH 61 HND CTS")).toBe(false);
  });

  it("keeps trip lines and drops encryption, media, and group notices", () => {
    const cleaned = cleanWhatsAppExport(androidExport);
    expect(cleaned).toContain("Jarrod: Hotel: Park Hyatt Tokyo");
    expect(cleaned).toContain("2027-05-12 to 2027-05-15");
    expect(cleaned).toContain("Joel: NH 61 HND CTS");
    expect(cleaned).toContain("Sam: TeamLab Planets in Tokyo");
    expect(cleaned).not.toMatch(/end-to-end encrypted|created group|Media omitted/i);
  });

  it("reads iPhone timestamps and invisible marks", () => {
    const cleaned = cleanWhatsAppExport(iphoneExport);
    expect(cleaned).toBe("Jarrod: Hotel: Park Hyatt Tokyo\nSam: Let's book TeamLab Planets");
  });

  it("uses the latest messages when a cleaned chat is long", () => {
    const lines = Array.from({ length: 160 }, (_, i) => `12/23/26, 1:04 AM - Jarrod: Place number ${i} in Tokyo with extra notes`);
    const prepared = prepareImportText(lines.join("\n"));
    expect(prepared.whatsapp).toBe(true);
    expect(prepared.truncated).toBe(true);
    expect(prepared.text.length).toBeLessThanOrEqual(4000);
    expect(prepared.text).toContain("Place number 159");
    expect(prepared.text).not.toContain("Place number 0 ");
  });

  it("leaves a normal confirmation unchanged", () => {
    const prepared = prepareImportText("Hotel: Park Hyatt Tokyo\nNH 61 HND CTS");
    expect(prepared).toEqual({
      text: "Hotel: Park Hyatt Tokyo\nNH 61 HND CTS",
      whatsapp: false,
      truncated: false,
    });
  });
});

describe("WhatsApp export files", () => {
  it("reads an Android text export", () => {
    const read = readWhatsAppExportFile(Buffer.from(androidExport, "utf8"), "WhatsApp Chat with Nippon V3.txt");
    expect(read.text).toContain("Park Hyatt Tokyo");
  });

  it("reads an iPhone zip that holds _chat.txt", () => {
    const zip = zipWithChat("_chat.txt", iphoneExport, 8);
    const read = readWhatsAppExportFile(zip, "WhatsApp Chat - Nippon V3.zip");
    expect(read.text).toContain("TeamLab Planets");
  });

  it("reads a stored zip as well as a deflated one", () => {
    const zip = zipWithChat("_chat.txt", iphoneExport, 0);
    expect(readWhatsAppExportFile(zip, "chat.zip").text).toContain("Park Hyatt Tokyo");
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
