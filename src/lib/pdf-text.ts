import { pdfHotelRows } from "./pdf-hotels";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

const TEXT_MAX = 40_000;
const PDF_MAX_PAGES = 25;
const INFLATE_MAX = 2_000_000;
const STREAM_MAX = 120;

let cachedCMapUrl: string | null | undefined;

function resolveCMapUrl(): string | null {
  if (cachedCMapUrl !== undefined) return cachedCMapUrl;
  const candidate = path.join(process.cwd(), "node_modules", "pdfjs-dist", "cmaps");
  if (existsSync(candidate)) {
    const url = pathToFileURL(candidate).href;
    cachedCMapUrl = url.endsWith("/") ? url : `${url}/`;
  } else {
    cachedCMapUrl = null;
  }
  return cachedCMapUrl;
}

/**
 * Full async PDF text extractor powered by pdfjs-dist with Adobe-Japan1/CID CMaps.
 * Handles Japanese railway tickets (Haruka Express, JR-West, Smart EX), compressed
 * object streams (/ObjStm), Type0 CID fonts, and multi-page booking confirmations.
 * Falls back to the sync `extractPdfText` scanner if pdfjs throws or returns empty.
 */
export async function extractPdfTextAsync(bytes: Buffer, tables?: string[][], coverage?: { truncated: boolean }): Promise<string> {
  if (bytes.length < 5 || bytes.toString("ascii", 0, 5) !== "%PDF-") return "";
  let destroyTask: (() => Promise<void>) | null = null;
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const cMapUrl = resolveCMapUrl();
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
      ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    });
    destroyTask = () => loadingTask.destroy();
    const doc = await loadingTask.promise;
    const totalPages = Math.min(doc.numPages, PDF_MAX_PAGES);
    const pageTexts: string[] = [];
    let totalLen = 0;
    let pagesRead = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      pagesRead++;
      if (tables && content.items.length <= 15000) {
        const runs = [];
        for (const item of content.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          const [, skew, tilt, , x, y] = item.transform;
          if (skew || tilt || !item.height || x < page.view[0] || x >= page.view[2] ||
              y < page.view[1] || y >= page.view[3]) continue;
          runs.push({ x, y, size: item.height, end: x + item.width, text: item.str.trim() });
        }
        tables.push(pdfHotelRows(runs));
      } else if (tables) tables.push([]);
      const lines: string[] = [];
      let currentLine = "";
      let lastY: number | null = null;

      for (const rawItem of content.items) {
        if (!rawItem || typeof rawItem !== "object" || !("str" in rawItem)) continue;
        const item = rawItem as { str?: unknown; hasEOL?: boolean; transform?: number[] };
        const str = typeof item.str === "string" ? item.str : "";
        const y = Array.isArray(item.transform) && typeof item.transform[5] === "number" ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = "";
        }
        if (str) {
          if (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ")) {
            currentLine += " ";
          }
          currentLine += str;
        }
        if (item.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = "";
          lastY = null;
        } else if (y !== null) {
          lastY = y;
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      const joined = lines.join("\n").trim();
      if (joined) {
        pageTexts.push(joined);
        totalLen += joined.length;
        if (totalLen >= TEXT_MAX) break;
      }
    }

    const result = pageTexts
      .join("\n\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, TEXT_MAX);

    // A blank separator page is still a page we read. Only the page or
    // text limits indicate that the reader stopped early.
    if (coverage) coverage.truncated = pagesRead < doc.numPages || result.length >= TEXT_MAX;
    if (tables && tables.length !== doc.numPages) tables.length = 0;
    if (result) return result;
  } catch {
    // Fall back to synchronous regex extraction below.
  } finally {
    if (destroyTask) {
      await destroyTask().catch(() => undefined);
    }
  }
  if (tables) tables.length = 0;
  return extractPdfText(bytes);
}

// Keep the original text for native bookings and scans. Table recognition
// only applies to complete, text-based lodging exports, never mixed tickets.
export async function readImportPdf(bytes: Buffer) {
  const tables: string[][] = [];
  const coverage = { truncated: false };
  const text = await extractPdfTextAsync(bytes, tables, coverage);
  const rows = tables.flat();
  const pdfSheet = rows.length && tables.every(page => page.length) &&
    !/\b(?:boarding pass|flight number|ticket number|reservation confirmation|check-in time|passenger)\b/i.test(text)
    ? ["Sheet: Lodging", "A: Dates | B: City | C: Hotel |", ...rows].join("\n")
    : undefined;
  return { text, pdfSheet, pdfTruncated: coverage.truncated };
}

/** Pull readable text out of a PDF synchronously. Booking PDFs with simple text work; prefer `extractPdfTextAsync` in async code. */
export function extractPdfText(bytes: Buffer): string {
  if (bytes.length < 5 || bytes.toString("ascii", 0, 5) !== "%PDF-") return "";
  const raw = bytes.toString("latin1");
  const chunks: string[] = [];
  collectStrings(raw, chunks);
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let streams = 0;
  while ((match = streamRe.exec(raw))) {
    streams += 1;
    if (streams > STREAM_MAX) break;
    const payload = Buffer.from(match[1] ?? "", "latin1");
    const inflated = inflateMaybe(payload);
    collectStrings((inflated ?? payload).toString("latin1"), chunks);
    if (chunks.join(" ").length >= TEXT_MAX) break;
  }
  return chunks
    .join(" ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TEXT_MAX);
}

function inflateMaybe(payload: Buffer): Buffer | null {
  try {
    return inflateSync(payload, { maxOutputLength: INFLATE_MAX });
  } catch {
    try {
      return inflateSync(payload.subarray(0, Math.max(0, payload.length - 1)), { maxOutputLength: INFLATE_MAX });
    } catch {
      return null;
    }
  }
}

function hasReadableChar(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

function decodeHexPdfString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length < 2 || clean.length % 2 !== 0) return "";
  if (clean.startsWith("FEFF") || clean.startsWith("feff")) {
    const body = clean.slice(4);
    if (body.length % 4 !== 0) return "";
    let out = "";
    for (let i = 0; i < body.length; i += 4) {
      const code = Number.parseInt(body.slice(i, i + 4), 16);
      if (!Number.isNaN(code) && code >= 0x20) out += String.fromCharCode(code);
    }
    return out;
  }
  const buf = Buffer.from(clean, "hex");
  const ascii = buf.toString("latin1");
  return /^[\x20-\x7e\r\n\t]+$/.test(ascii) ? ascii : "";
}

function collectStrings(source: string, chunks: string[]): void {
  const literal = /\((?:\\.|[^\\)])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = literal.exec(source))) {
    const text = unescapePdf(match[0].slice(1, -1)).trim();
    if (text && hasReadableChar(text)) chunks.push(text);
  }
  const hexRe = /<([0-9A-Fa-f\s]{4,})>/g;
  while ((match = hexRe.exec(source))) {
    const decoded = decodeHexPdfString(match[1] ?? "").trim();
    if (decoded && hasReadableChar(decoded)) chunks.push(decoded);
  }
}

function unescapePdf(value: string): string {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\(\d{1,3})/g, (_, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)));
}

/** Tiny one-page PDF with a single text line. Used by tests. */
export function pdfWithText(line: string): Buffer {
  const safe = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const stream = `BT /F1 12 Tf 10 100 Td (${safe}) Tj ET`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 400 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let offset = 9;
  const offsets = [0];
  let body = "%PDF-1.1\n";
  for (const object of objects) {
    offsets.push(offset);
    body += object;
    offset += object.length;
  }
  const xrefStart = body.length;
  let xref = `xref\n0 6\n0000000000 65535 f \n`;
  for (let i = 1; i <= 5; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `${xref}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}
