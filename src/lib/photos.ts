const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const PDF_MAX_BYTES = 8 * 1024 * 1024;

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
