import { inflateSync } from "node:zlib";

const TEXT_MAX = 20_000;
const INFLATE_MAX = 1_000_000;
const STREAM_MAX = 40;

/** Pull readable text out of a PDF. Booking PDFs with real text work. Scanned pages often return empty. */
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

function collectStrings(source: string, chunks: string[]): void {
  const literal = /\((?:\\.|[^\\)])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = literal.exec(source))) {
    const text = unescapePdf(match[0].slice(1, -1)).trim();
    if (text && /[A-Za-z0-9]/.test(text)) chunks.push(text);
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
