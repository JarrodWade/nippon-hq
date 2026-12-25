const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const PDF_MAX_BYTES = 8 * 1024 * 1024;
const FILE_MAX_BYTES = 8 * 1024 * 1024;

export type FolderFileMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/msword"
  | "application/rtf"
  | "text/rtf"
  | "application/vnd.oasis.opendocument.text"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "text/csv";

export function sniffImage(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function sniffPdf(bytes: Buffer): boolean {
  return bytes.length >= 5 && bytes.toString("ascii", 0, 5) === "%PDF-";
}

export function assertImage(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" {
  if (bytes.length === 0 || bytes.length > IMAGE_MAX_BYTES) {
    throw Object.assign(new Error("Photo must be a JPEG, PNG or WebP up to 3 MB"), { status: 400 });
  }
  const mime = sniffImage(bytes);
  if (!mime) {
    throw Object.assign(new Error("Photo must be a JPEG, PNG or WebP up to 3 MB"), { status: 400 });
  }
  return mime;
}

export function assertDocument(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" {
  if (sniffPdf(bytes)) {
    if (bytes.length === 0 || bytes.length > PDF_MAX_BYTES) {
      throw Object.assign(new Error("Document must be a PDF up to 8 MB"), { status: 400 });
    }
    return "application/pdf";
  }
  return assertImage(bytes);
}

export function sniffFolderFile(bytes: Buffer, filename = ""): FolderFileMime | null {
  if (sniffPdf(bytes) && bytes.length > 0 && bytes.length <= PDF_MAX_BYTES) return "application/pdf";
  const image = sniffImage(bytes);
  if (image && bytes.length >= 1 && bytes.length <= IMAGE_MAX_BYTES) return image;
  if (bytes.length === 0 || bytes.length > FILE_MAX_BYTES) return null;
  const lower = filename.toLowerCase();
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    const packed = bytes.toString("latin1");
    if (packed.includes("word/") || lower.endsWith(".docx")) {
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }
    if (packed.includes("xl/") || lower.endsWith(".xlsx")) {
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }
    if (packed.includes("opendocument.text") || lower.endsWith(".odt")) {
      return "application/vnd.oasis.opendocument.text";
    }
  }
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return "application/msword";
  }
  if (bytes.toString("ascii", 0, 5) === "{\\rtf") return "application/rtf";
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) return lower.endsWith(".csv") ? "text/csv" : null;
  return null;
}

export function assertFolderFile(bytes: Buffer, filename = ""): FolderFileMime {
  const mime = sniffFolderFile(bytes, filename);
  if (!mime) {
    throw Object.assign(new Error("Add a photo, PDF, Word, spreadsheet, or email file up to 8 MB"), { status: 400 });
  }
  return mime;
}
