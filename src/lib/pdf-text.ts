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

function isReadablePdfChar(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code === 9 || code === 10 || code === 13 || (code >= 32 && code < 127)) return true;
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char);
}

/** True when extracted PDF text is mostly ASCII or Japanese/Korean letters, not stream bytes. */
export function isReadablePdfText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  let readable = 0;
  for (const char of trimmed) {
    if (isReadablePdfChar(char)) readable += 1;
  }
  return readable / trimmed.length >= 0.85 && /[\p{L}\p{N}]/u.test(trimmed);
}

function readableCharCount(text: string): number {
  let count = 0;
  for (const char of text) {
    if (/[\p{L}\p{N}]/u.test(char)) count += 1;
  }
  return count;
}

function pickBestPdfText(...candidates: string[]): string {
  let best = "";
  let bestCount = 0;
  for (const candidate of candidates) {
    if (!isReadablePdfText(candidate)) continue;
    const count = readableCharCount(candidate);
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function tidyPdfText(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, TEXT_MAX);
}

/**
 * Full async PDF text extractor powered by pdfjs-dist with Adobe-Japan1/CID CMaps.
 * Handles Japanese railway tickets (JR, airport expresses, Smart EX), compressed
 * object streams (/ObjStm), Type0 CID fonts, and multi-page booking confirmations.
 * Falls back to ToUnicode CID decoding, then the sync scanner, and never returns
 * binary stream garbage as document text.
 */
export async function extractPdfTextAsync(bytes: Buffer, tables?: string[][], coverage?: { truncated: boolean }): Promise<string> {
  if (bytes.length < 5 || bytes.toString("ascii", 0, 5) !== "%PDF-") return "";
  let destroyTask: (() => Promise<void>) | null = null;
  let pdfjsText = "";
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

    const result = tidyPdfText(pageTexts.join("\n\n"));

    // A blank separator page is still a page we read. Only the page or
    // text limits indicate that the reader stopped early.
    if (coverage) coverage.truncated = pagesRead < doc.numPages || result.length >= TEXT_MAX;
    if (tables && tables.length !== doc.numPages) tables.length = 0;
    if (isReadablePdfText(result)) pdfjsText = result;
  } catch {
    // Fall back to CID / sync extraction below.
  } finally {
    if (destroyTask) {
      await destroyTask().catch(() => undefined);
    }
  }
  // Prefer pdfjs or ToUnicode text so line breaks stay intact. The sync
  // scanner collapses whitespace and is only a last resort.
  const best = pickBestPdfText(pdfjsText, extractCidPdfText(bytes));
  if (best) return best;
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
  const text = chunks
    .join(" ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TEXT_MAX);
  return isReadablePdfText(text) ? text : "";
}

type CMap = Map<number, string>;

function hexToUnicode(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length < 2 || clean.length % 2 !== 0) return "";
  let out = "";
  const width = clean.length % 4 === 0 ? 4 : 2;
  for (let i = 0; i + width - 1 < clean.length; i += width) {
    const code = Number.parseInt(clean.slice(i, i + width), 16);
    if (!Number.isNaN(code) && code >= 0x20) out += String.fromCharCode(code);
  }
  return out;
}

function parseToUnicodeCMap(source: string): CMap {
  const map: CMap = new Map();
  for (const block of source.matchAll(/beginbfchar\s*([\s\S]*?)endbfchar/g)) {
    for (const match of (block[1] ?? "").matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const cid = Number.parseInt(match[1] ?? "", 16);
      const value = hexToUnicode(match[2] ?? "");
      if (!Number.isNaN(cid) && value) map.set(cid, value);
    }
  }
  for (const block of source.matchAll(/beginbfrange\s*([\s\S]*?)endbfrange/g)) {
    const body = block[1] ?? "";
    for (const match of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const start = Number.parseInt(match[1] ?? "", 16);
      const end = Number.parseInt(match[2] ?? "", 16);
      const dest = Number.parseInt(match[3] ?? "", 16);
      if ([start, end, dest].some((n) => Number.isNaN(n)) || end < start || end - start > 512) continue;
      for (let cid = start; cid <= end; cid += 1) {
        map.set(cid, String.fromCharCode(dest + (cid - start)));
      }
    }
  }
  return map;
}

function decodeCidHex(hex: string, maps: CMap[]): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length < 2 || clean.length % 2 !== 0) return "";
  const width = clean.length % 4 === 0 ? 4 : 2;
  const cids: number[] = [];
  for (let i = 0; i + width - 1 < clean.length; i += width) {
    cids.push(Number.parseInt(clean.slice(i, i + width), 16));
  }
  let best = "";
  let bestHits = 0;
  for (const map of maps) {
    let hits = 0;
    let out = "";
    for (const cid of cids) {
      const value = map.get(cid);
      if (value) {
        hits += 1;
        out += value;
      }
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = out;
    }
  }
  return bestHits > 0 && bestHits / cids.length >= 0.6 ? best : "";
}

function collectPdfStreams(bytes: Buffer): string[] {
  const raw = bytes.toString("latin1");
  const streams: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = streamRe.exec(raw))) {
    count += 1;
    if (count > STREAM_MAX) break;
    const payload = Buffer.from(match[1] ?? "", "latin1");
    const inflated = inflateMaybe(payload);
    streams.push((inflated ?? payload).toString("latin1"));
  }
  return streams;
}

/**
 * Decode Type0 / Identity-H text with embedded ToUnicode CMaps.
 * Used when pdfjs cannot read a Type0 / ToUnicode ticket PDF.
 */
export function extractCidPdfText(bytes: Buffer): string {
  if (bytes.length < 5 || bytes.toString("ascii", 0, 5) !== "%PDF-") return "";
  const streams = collectPdfStreams(bytes);
  const maps = streams
    .filter((stream) => /beginbfchar|beginbfrange/.test(stream))
    .map(parseToUnicodeCMap)
    .filter((map) => map.size > 0);
  if (maps.length === 0) return "";

  const lines: string[] = [];
  for (const stream of streams) {
    if (!/(?:Tj|TJ|BT)\b/.test(stream) || /beginbfchar|beginbfrange/.test(stream)) continue;
    const parts: string[] = [];
    for (const match of stream.matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
      const decoded = decodeCidHex(match[1] ?? "", maps).trim();
      if (decoded) parts.push(decoded);
    }
    for (const match of stream.matchAll(/\((?:\\.|[^\\)])*\)/g)) {
      const literal = unescapePdf(match[0].slice(1, -1)).trim();
      if (literal && isReadablePdfText(literal)) parts.push(literal);
    }
    if (parts.length > 0) lines.push(parts.join(" "));
  }
  return tidyPdfText(lines.join("\n"));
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
    if (text && hasReadableChar(text) && isReadablePdfText(text)) chunks.push(text);
  }
  const hexRe = /<([0-9A-Fa-f\s]{4,})>/g;
  while ((match = hexRe.exec(source))) {
    const decoded = decodeHexPdfString(match[1] ?? "").trim();
    if (decoded && hasReadableChar(decoded) && isReadablePdfText(decoded)) chunks.push(decoded);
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

/** One-page Type0 / Identity-H PDF with a ToUnicode CMap. Used by tests. */
export function pdfWithCidText(line: string): Buffer {
  const chars: string[] = [];
  for (const char of line) {
    if (!chars.includes(char)) chars.push(char);
  }
  const cidOf = new Map(chars.map((char, index) => [char, index + 1]));
  const bfchars = chars
    .map((char) => `<${cidOf.get(char)!.toString(16).toUpperCase().padStart(4, "0")}><${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`)
    .join("\n");
  const tounicode = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapType 2 def.
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${chars.length} beginbfchar
${bfchars}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`;
  const hex = [...line].map((char) => cidOf.get(char)!.toString(16).toUpperCase().padStart(4, "0")).join("");
  const content = `BT /F1 12 Tf 40 700 Td <${hex}> Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1200 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type0 /BaseFont /Calibri /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>",
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Calibri /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>",
    `<< /Length ${tounicode.length} >>\nstream\n${tounicode}\nendstream`,
  ];
  let offset = 9;
  const offsets = [0];
  let body = "%PDF-1.4\n";
  objects.forEach((object, index) => {
    offsets.push(offset);
    const chunk = `${index + 1} 0 obj\n${object}\nendobj\n`;
    body += chunk;
    offset += chunk.length;
  });
  const xrefStart = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `${xref}trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}
