import { deflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { extractDocumentUnit } from "../src/lib/document-extract";
import {
  extractCidPdfText,
  extractPdfText,
  extractPdfTextAsync,
  pdfWithCidText,
  pdfWithText,
  readImportPdf,
} from "../src/lib/pdf-text";
import { sql } from "../src/lib/db";
import { runWithTrip } from "../src/lib/trip-context";
import { addTripEmail, addTripFile } from "../src/lib/trip-documents";
import { looksLikeTrainTicket, parseTrainTicket } from "../src/lib/train-import";
import { openTestSession } from "./helpers";

function pdfWithFlateUtf16(textLines: string[]): Buffer {
  const ops = textLines
    .map((line, i) => {
      const utf16be = Buffer.alloc(2 + line.length * 2);
      utf16be[0] = 0xfe;
      utf16be[1] = 0xff;
      for (let j = 0; j < line.length; j += 1) {
        utf16be.writeUInt16BE(line.charCodeAt(j), 2 + j * 2);
      }
      return `BT /F1 12 Tf 10 ${200 - i * 18} Td <${utf16be.toString("hex").toUpperCase()}> Tj ET`;
    })
    .join("\n");
  const compressed = deflateSync(Buffer.from(ops, "latin1"));
  const header = Buffer.from(
    "%PDF-1.4\n" +
      "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
      "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R >> endobj\n" +
      `4 0 obj << /Filter /FlateDecode /Length ${compressed.length} >> stream\n`,
    "latin1",
  );
  const footer = Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1");
  return Buffer.concat([header, compressed, footer]);
}

describe("PDF text extraction", () => {
  it("distinguishes a blank separator page from reaching the page cap", async () => {
    function pages(count: number) {
      const ids = Array.from({ length: count }, (_, i) => (i + 3) + " 0 R");
      const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [" + ids.join(" ") + "] /Count " + count + " >>",
        ...ids.map((_, i) => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300]" +
          (i === 1 ? "" : " /Contents " + (count + 3) + " 0 R") +
          " /Resources << /Font << /F1 " + (count + 4) + " 0 R >> >> >>"),
        "<< >> stream\nBT /F1 12 Tf 10 100 Td (Museum) Tj ET\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ];
      return Buffer.from("%PDF-1.4\n" + objects.map((o, i) => (i + 1) + " 0 obj " + o + " endobj\n").join("") +
        "trailer << /Size " + (objects.length + 1) + " /Root 1 0 R >>\n%%EOF");
    }
    const short = await readImportPdf(pages(3));
    expect(short.text.match(/Museum/g)).toHaveLength(2);
    expect(short.pdfTruncated).toBe(false);
    expect((await readImportPdf(pages(26))).pdfTruncated).toBe(true);
  });

  it("extracts readable text via extractPdfTextAsync from a standard PDF", async () => {
    const pdf = pdfWithText("JR-WEST Haruka 24 Kansai Airport to Kyoto 2027-02-14 14:14");
    const text = await extractPdfTextAsync(pdf);
    expect(text).toContain("Haruka 24");
    expect(text).toContain("Kansai Airport");
    expect(text).toContain("Kyoto");
  });

  it("extracts UTF-16BE Japanese/English text from FlateDecode streams", async () => {
    const pdf = pdfWithFlateUtf16([
      "はるか 24 関西空港 -> 京都",
      "Haruka 24 Kansai Airport to Kyoto",
    ]);
    const syncText = extractPdfText(pdf);
    expect(syncText).toContain("関西空港");
    expect(syncText).toContain("Haruka 24");
    const asyncText = await extractPdfTextAsync(pdf);
    expect(asyncText).toContain("Haruka 24");
  });

  it("extracts Type0 / ToUnicode Haruka e-ticket text instead of binary garbage", async () => {
    const title = "[E-Ticket] HARUKA TICKET KYOTO - KIX (01/10/2023~) 1WAY";
    const pdf = pdfWithCidText(title);
    expect(extractCidPdfText(pdf)).toContain("HARUKA TICKET KYOTO - KIX");
    const asyncText = await extractPdfTextAsync(pdf);
    expect(asyncText).toContain("HARUKA");
    expect(asyncText).toContain("KYOTO");
    expect(asyncText).toContain("KIX");
    expect(asyncText).not.toMatch(/[\x00-\x08\x0e-\x1f]/);
  });

  it("extracts a non-Haruka Type0 / ToUnicode train e-ticket", async () => {
    const title = "[E-Ticket] THUNDERBIRD TICKET OSAKA - KIX (01/04/2027~) 1WAY";
    const pdf = pdfWithCidText(title);
    const asyncText = await extractPdfTextAsync(pdf);
    expect(asyncText).toContain("THUNDERBIRD");
    expect(asyncText).toContain("OSAKA");
    expect(asyncText).toContain("KIX");
    expect(looksLikeTrainTicket(asyncText)).toBe(true);
    const parsed = parseTrainTicket(asyncText);
    expect(parsed?.kind).toBe("train");
    expect(parsed?.fromPlace).toBe("Osaka");
    expect(parsed?.toPlace).toBe("Kansai Airport");
    expect(parsed?.trainName).toBe("Thunderbird");
    expect(parsed?.departAt).toBeNull();
  });

  it("does not treat unreadable PDF stream bytes as document text", async () => {
    const garbage = Buffer.alloc(240, 0x80);
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj << /Length 240 >> stream\n", "latin1"),
      garbage,
      Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
    ]);
    expect(extractPdfText(pdf)).toBe("");
    expect(await extractPdfTextAsync(pdf)).toBe("");
  });
});

describe("Haruka Express train ticket recognition", () => {
  it("classifies and parses a JR-West Haruka Express voucher mentioning Kansai Airport (KIX)", () => {
    const sample = [
      "JR-WEST WEST QR e-Ticket",
      "Limited Express HARUKA 24",
      "Kansai Airport (KIX) → Kyoto",
      "Departure Date: 2027-02-14",
      "14:14 -> 15:34",
      "Car 4 Seat 6A",
      "Confirmation: ABC123",
    ].join("\n");

    expect(looksLikeTrainTicket(sample)).toBe(true);
    const parsed = parseTrainTicket(sample);
    expect(parsed).not.toBeNull();
    expect(parsed?.kind).toBe("train");
    expect(parsed?.fromPlace).toBe("Kansai Airport");
    expect(parsed?.toPlace).toBe("Kyoto");
    expect(parsed?.trainName).toBe("Haruka");
    expect(parsed?.trainNumber).toBe("24");
    expect(parsed?.car).toBe("4");
    expect(parsed?.seat).toBe("6A");
    expect(parsed?.confirmation).toBe("ABC123");
  });

  it("recognizes Japanese Haruka Express route text", () => {
    const sample = "関空特急 はるか 24号\n関西国際空港 → 京都\n2027-02-14 14:14 15:34\n4号車 6番A席";
    expect(looksLikeTrainTicket(sample)).toBe(true);
    const parsed = parseTrainTicket(sample);
    expect(parsed?.kind).toBe("train");
    expect(parsed?.fromPlace).toBe("Kansai Airport");
    expect(parsed?.toPlace).toBe("京都");
  });

  it("classifies a Haruka e-ticket title as a train and keeps only fields the PDF shows", () => {
    const sample = "[E-Ticket] HARUKA TICKET KYOTO - KIX (01/10/2023~) 1WAY";
    expect(looksLikeTrainTicket(sample)).toBe(true);
    const parsed = parseTrainTicket(sample, {
      tripYear: 2026,
      tripMonth: 3,
      windowStart: "2026-03-01",
      windowEnd: "2026-03-31",
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.kind).toBe("train");
    expect(parsed?.fromPlace).toBe("Kyoto");
    expect(parsed?.toPlace).toBe("Kansai Airport");
    expect(parsed?.trainName).toBe("Haruka");
    expect(parsed?.trainNumber).toBeNull();
    expect(parsed?.departAt).toBeNull();
    expect(parsed?.arriveAt).toBeNull();
    expect(parsed?.seat).toBeNull();
    expect(parsed?.car).toBeNull();
    expect(parsed?.notes).toContain("Valid from 01/10/2023");
    expect(parsed?.notes).toContain("One way");
  });

  it("classifies a non-Haruka airport-express e-ticket from station codes", () => {
    const thunderbird = "[E-Ticket] THUNDERBIRD TICKET OSAKA - KIX (01/04/2027~) 1WAY";
    expect(looksLikeTrainTicket(thunderbird)).toBe(true);
    expect(parseTrainTicket(thunderbird)).toMatchObject({
      kind: "train",
      fromPlace: "Osaka",
      toPlace: "Kansai Airport",
      trainName: "Thunderbird",
      departAt: null,
    });

    const nex = "[E-Ticket] N'EX TICKET TOKYO - NRT 1WAY";
    expect(looksLikeTrainTicket(nex)).toBe(true);
    expect(parseTrainTicket(nex)).toMatchObject({
      kind: "train",
      fromPlace: "Tokyo",
      toPlace: "Narita Airport",
      departAt: null,
    });
  });
});

describe("multi-PDF Haruka Express extraction", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("extracts both Haruka Express PDFs attached to a single forwarded email", async () => {
    await openTestSession("Jarrod");
    const [jarrod] = await sql<{ id: string; name: string }>(
      "select id, name from users where name = 'Jarrod' limit 1",
    );
    expect(jarrod).toBeDefined();
    const outboundPdf = pdfWithText(
      "JR-WEST HARUKA 24 Kansai Airport to Kyoto Date: 2027-02-14 14:14 to 15:34 Car 4 Seat 6A",
    );
    const returnPdf = pdfWithText(
      "JR-WEST HARUKA 31 Kyoto to Kansai Airport Date: 2027-02-23 11:00 to 12:20 Car 4 Seat 8B",
    );
    const inboundId = "inbound-haruka-pair";
    await sql(
      `insert into inbound_mail (id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status)
       values ($1, $2, 'jarrod@example.com', 'jarrod@example.com', 'jarrod@example.com', 'Haruka Express Tickets', 'See attached JR-West PDFs.', 'trip-nippon-v3', $3, 'placed')`,
      [inboundId, "resend-haruka-pair", jarrod!.id],
    );

    const result = await runWithTrip(
      { tripId: "trip-nippon-v3", user: jarrod!, role: "owner" },
      async () => {
        const email = await addTripEmail({
          name: "Haruka Express Tickets",
          text: "Subject: Haruka Express Tickets\n\nSee attached JR-West PDFs.",
          sourceInboundId: inboundId,
          extractionStatus: "queued",
        });
        const outDoc = await addTripFile({
          bytes: outboundPdf,
          mime: "application/pdf",
          name: "haruka-outbound.pdf",
          sourceInboundId: inboundId,
          extractionStatus: "queued",
        });
        const retDoc = await addTripFile({
          bytes: returnPdf,
          mime: "application/pdf",
          name: "haruka-return.pdf",
          sourceInboundId: inboundId,
          extractionStatus: "queued",
        });
        return extractDocumentUnit(
          { primary: email, siblings: [outDoc, retDoc] },
          { sessionHash: "test-session", userId: jarrod!.id, force: true },
        );
      },
    );

    expect(result).not.toBeNull();
    const trains = (result?.extractedItems ?? []).filter((item) => item.kind === "train");
    expect(trains).toHaveLength(2);
    expect(trains[0]?.fromPlace).toBe("Kansai Airport");
    expect(trains[0]?.toPlace).toBe("Kyoto");
    expect(trains[1]?.fromPlace).toBe("Kyoto");
    expect(trains[1]?.toPlace).toBe("Kansai Airport");
  });

  it("extracts a hashed Haruka e-ticket PDF into a train item", async () => {
    await openTestSession("Jarrod");
    const [jarrod] = await sql<{ id: string; name: string }>(
      "select id, name from users where name = 'Jarrod' limit 1",
    );
    expect(jarrod).toBeDefined();
    const pdf = pdfWithCidText("[E-Ticket] HARUKA TICKET KYOTO - KIX (01/10/2023~) 1WAY");
    const result = await runWithTrip(
      { tripId: "trip-nippon-v3", user: jarrod!, role: "owner" },
      async () => {
        const doc = await addTripFile({
          bytes: pdf,
          mime: "application/pdf",
          name: "cbe58282651449965210f34ca0da280e.pdf",
          extractionStatus: "queued",
        });
        return extractDocumentUnit(
          { primary: doc, siblings: [] },
          { sessionHash: "test-session-haruka-eticket", userId: jarrod!.id, force: true },
        );
      },
    );

    expect(result).not.toBeNull();
    const trains = (result?.extractedItems ?? []).filter((item) => item.kind === "train");
    expect(trains).toHaveLength(1);
    expect(trains[0]?.fromPlace).toBe("Kyoto");
    expect(trains[0]?.toPlace).toBe("Kansai Airport");
    expect(trains[0]?.trainName).toBe("Haruka");
    expect(trains[0]?.departAt).toBeNull();
  });

  it("extracts a hashed non-Haruka Type0 e-ticket PDF into a train item", async () => {
    await openTestSession("Jarrod");
    const [jarrod] = await sql<{ id: string; name: string }>(
      "select id, name from users where name = 'Jarrod' limit 1",
    );
    expect(jarrod).toBeDefined();
    const pdf = pdfWithCidText("[E-Ticket] THUNDERBIRD TICKET OSAKA - KIX (01/04/2027~) 1WAY");
    const result = await runWithTrip(
      { tripId: "trip-nippon-v3", user: jarrod!, role: "owner" },
      async () => {
        const doc = await addTripFile({
          bytes: pdf,
          mime: "application/pdf",
          name: "9f3a1c0e7b2d4a88c1e0f6aa21bd7740.pdf",
          extractionStatus: "queued",
        });
        return extractDocumentUnit(
          { primary: doc, siblings: [] },
          { sessionHash: "test-session-thunderbird-eticket", userId: jarrod!.id, force: true },
        );
      },
    );

    expect(result).not.toBeNull();
    const trains = (result?.extractedItems ?? []).filter((item) => item.kind === "train");
    expect(trains).toHaveLength(1);
    expect(trains[0]?.fromPlace).toBe("Osaka");
    expect(trains[0]?.toPlace).toBe("Kansai Airport");
    expect(trains[0]?.trainName).toBe("Thunderbird");
    expect(trains[0]?.departAt).toBeNull();
  });
});
