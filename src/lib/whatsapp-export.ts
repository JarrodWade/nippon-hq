import { inflateRawSync } from "node:zlib";

/** Raw paste or file contents accepted before cleaning. */
export const IMPORT_RAW_TEXT_MAX = 200_000;
/** Cleaned text handed to the existing import reader. */
export const IMPORT_TEXT_MAX = 4000;
export const WHATSAPP_EXPORT_FILE_MAX = 2 * 1024 * 1024;

const LTR = /[\u200e\u200f\u202a-\u202e\ufeff]/g;

const HEADER_IOS =
  /^\[(\d{1,4}[./-]\d{1,2}[./-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap]\.?\s*M\.?)?)\]\s+(.+)$/;
const HEADER_ANDROID =
  /^(\d{1,4}[./-]\d{1,2}[./-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap]\.?\s*M\.?)?)\s+-\s+(.+)$/;

const SYSTEM_BODY =
  /^(?:messages and calls are end-to-end encrypted|.* created (?:this )?group\b|.* added\b|.* removed\b|.* left$|.* joined using|.* changed (?:the subject|this group's|the group)|.* changed their phone number|your security code with\b|missed (?:voice|video) call|.* omitted$|.*\(file attached\)$|<attached:|<media omitted>|this message was deleted|you deleted this message|waiting for this message)/i;

export type PreparedImportText = {
  text: string;
  whatsapp: boolean;
  truncated: boolean;
};

function stripMarks(value: string): string {
  return value.replace(LTR, "").replace(/^\uFEFF/, "");
}

function matchHeaderBody(line: string): string | null {
  const clean = stripMarks(line);
  const match = clean.match(HEADER_IOS) ?? clean.match(HEADER_ANDROID);
  return match?.[3] ?? null;
}

export function looksLikeWhatsAppExport(text: string, filename = ""): boolean {
  const name = filename.trim().toLowerCase();
  const namedExport = name === "_chat.txt" || name.includes("whatsapp chat") || name.endsWith(".zip");
  for (const line of text.split(/\r?\n/)) {
    const rest = matchHeaderBody(line);
    if (!rest) continue;
    if (namedExport) return true;
    const { sender, body } = splitSender(rest);
    if (sender || SYSTEM_BODY.test(body)) return true;
  }
  return false;
}

function splitSender(rest: string): { sender: string | null; body: string } {
  const cut = rest.indexOf(": ");
  if (cut <= 0 || cut > 80) return { sender: null, body: rest.trim() };
  return { sender: rest.slice(0, cut).trim(), body: rest.slice(cut + 2).trim() };
}

function keepBody(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  if (SYSTEM_BODY.test(trimmed)) return false;
  if (/^<.*>$/.test(trimmed) && /omit|attach|media/i.test(trimmed)) return false;
  return true;
}

/** Turn a WhatsApp chat export into plain trip notes the existing importer can read. */
export function cleanWhatsAppExport(raw: string): string {
  const lines = stripMarks(raw).split(/\r?\n/);
  const kept: string[] = [];
  let current: { sender: string | null; body: string } | null = null;

  const flush = () => {
    if (!current) return;
    if (current.sender && keepBody(current.body)) {
      kept.push(current.body.trim());
    } else if (!current.sender && keepBody(current.body) && !SYSTEM_BODY.test(current.body)) {
      // System lines have no "Name: " prefix; drop those and keep stray text.
      if (!/end-to-end encrypted|created group|changed the subject/i.test(current.body)) {
        kept.push(current.body);
      }
    }
    current = null;
  };

  for (const line of lines) {
    const rest = matchHeaderBody(line);
    if (rest !== null) {
      flush();
      current = splitSender(rest);
      continue;
    }
    if (current) {
      const extra = stripMarks(line).trimEnd();
      if (extra) current.body = current.body ? `${current.body}\n${extra}` : extra;
    }
  }
  flush();
  return kept.join("\n").trim();
}

function latestSlice(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const sliced = text.slice(text.length - max);
  const breakAt = sliced.indexOf("\n");
  const kept = breakAt >= 0 && breakAt < sliced.length - 1 ? sliced.slice(breakAt + 1) : sliced;
  return { text: kept.trim(), truncated: true };
}

export function prepareImportText(raw: string, filename = ""): PreparedImportText {
  const source = raw.replace(/^\uFEFF/, "");
  if (!looksLikeWhatsAppExport(source, filename)) {
    const sliced = source.trim().slice(0, IMPORT_TEXT_MAX);
    return { text: sliced, whatsapp: false, truncated: source.trim().length > IMPORT_TEXT_MAX };
  }
  const cleaned = cleanWhatsAppExport(source);
  if (!cleaned) {
    throw Object.assign(new Error("That WhatsApp export had no trip messages to read"), { status: 400 });
  }
  const sliced = latestSlice(cleaned, IMPORT_TEXT_MAX);
  return { text: sliced.text, whatsapp: true, truncated: sliced.truncated };
}

function isZip(bytes: Buffer): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}

function decodeText(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.toString("utf16le");
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = Buffer.alloc(bytes.length - 2);
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      swapped[i - 2] = bytes[i + 1]!;
      swapped[i - 1] = bytes[i]!;
    }
    return swapped.toString("utf16le");
  }
  return bytes.toString("utf8");
}

function findEocd(bytes: Buffer): number {
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return i;
  }
  return -1;
}

function readZipChatText(bytes: Buffer): string {
  const eocd = findEocd(bytes);
  if (eocd < 0) throw Object.assign(new Error("That zip is not a WhatsApp chat export"), { status: 400 });
  const entries = bytes.readUInt16LE(eocd + 10);
  const centralSize = bytes.readUInt32LE(eocd + 12);
  const centralOffset = bytes.readUInt32LE(eocd + 16);
  if (entries > 80 || centralOffset + centralSize > bytes.length) {
    throw Object.assign(new Error("That zip is too large to read as a chat export"), { status: 400 });
  }

  let offset = centralOffset;
  let chosen: { name: string; method: number; compressed: number; uncompressed: number; local: number } | null = null;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) {
      throw Object.assign(new Error("That zip is not a WhatsApp chat export"), { status: 400 });
    }
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const uncompressed = bytes.readUInt32LE(offset + 24);
    const nameLen = bytes.readUInt16LE(offset + 28);
    const extraLen = bytes.readUInt16LE(offset + 30);
    const commentLen = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");
    offset += 46 + nameLen + extraLen + commentLen;
    const base = name.split("/").pop() ?? name;
    if (name.includes("..") || name.startsWith("__MACOSX/") || base.startsWith("._")) continue;
    if (!base.toLowerCase().endsWith(".txt")) continue;
    if (uncompressed > IMPORT_RAW_TEXT_MAX * 2) {
      throw Object.assign(new Error("That chat export is too large"), { status: 400 });
    }
    if (!chosen || base === "_chat.txt" || /whatsapp chat/i.test(base)) {
      chosen = { name: base, method, compressed, uncompressed, local };
      if (base === "_chat.txt") break;
    }
  }
  if (!chosen) throw Object.assign(new Error("That zip has no WhatsApp chat text"), { status: 400 });
  if (chosen.local + 30 > bytes.length || bytes.readUInt32LE(chosen.local) !== 0x04034b50) {
    throw Object.assign(new Error("That zip is not a WhatsApp chat export"), { status: 400 });
  }
  const nameLen = bytes.readUInt16LE(chosen.local + 26);
  const extraLen = bytes.readUInt16LE(chosen.local + 28);
  const dataStart = chosen.local + 30 + nameLen + extraLen;
  const data = bytes.subarray(dataStart, dataStart + chosen.compressed);
  let inflated: Buffer;
  if (chosen.method === 0) inflated = Buffer.from(data);
  else if (chosen.method === 8) {
    inflated = inflateRawSync(data, { maxOutputLength: IMPORT_RAW_TEXT_MAX * 2 });
  } else {
    throw Object.assign(new Error("That zip uses a compression the app cannot read"), { status: 400 });
  }
  if (inflated.length > IMPORT_RAW_TEXT_MAX * 2) {
    throw Object.assign(new Error("That chat export is too large"), { status: 400 });
  }
  return decodeText(inflated);
}

export function readWhatsAppExportFile(bytes: Buffer, filename: string): { text: string; filename: string } {
  if (bytes.length === 0) throw Object.assign(new Error("That file is empty"), { status: 400 });
  if (bytes.length > WHATSAPP_EXPORT_FILE_MAX) {
    throw Object.assign(new Error("WhatsApp export must be a text file or zip up to 2 MB"), { status: 400 });
  }
  const name = filename.trim() || "chat.txt";
  const text = isZip(bytes) || name.toLowerCase().endsWith(".zip") ? readZipChatText(bytes) : decodeText(bytes);
  if (!text.trim()) throw Object.assign(new Error("That file has no chat text"), { status: 400 });
  // Files from the dedicated WhatsApp picker must never fall back to ordinary
  // booking text. A filename alone is insufficient evidence we can strip senders.
  const selected = text.slice(0, IMPORT_RAW_TEXT_MAX);
  if (!looksLikeWhatsAppExport(selected)) {
    throw Object.assign(new Error("Could not recognize WhatsApp message headers. Paste only the trip details instead."), { status: 400 });
  }
  return { text: selected, filename: name };
}
