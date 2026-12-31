const MAX_EDGE = 1600;
const MAX_BYTES = 2_800_000;

async function decodeToCanvas(file: File, edge = MAX_EDGE): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return drawScaled(bitmap, bitmap.width, bitmap.height, edge);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement for formats Safari decodes via <img>
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(/\.hei[cf]$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type)
        ? "Could not open this HEIC photo. Try a screenshot or export it as JPEG."
        : "Could not read that photo."));
      el.src = url;
    });
    return drawScaled(img, img.naturalWidth || img.width, img.naturalHeight || img.height, edge);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawScaled(
  source: CanvasImageSource,
  width: number,
  height: number,
  edge: number,
): HTMLCanvasElement {
  const longest = Math.max(width, height, 1);
  const scale = Math.min(1, edge / longest);
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Could not encode photo as JPEG."));
        else resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

export async function prepareReceiptPhoto(file: File): Promise<File> {
  return prepareTripPhoto(file, "receipt");
}

export async function walletPhotoFile(file: File, count: number) {
  const canvas = await decodeToCanvas(file, 2400);
  const limit = Math.min(MAX_BYTES, 4000000 / count);
  for (const quality of [0.91, 0.83, 0.74]) {
    const photo = await canvasToJpeg(canvas, quality);
    if (photo.size <= limit) return photo;
  }
  throw Error("Try a closer crop or fewer photos so the print stays readable.");
}

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export function isKeptDocumentFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    isPdfFile(file) ||
    /\.(eml|txt|docx|doc|rtf|odt|xlsx|csv)$/i.test(name) ||
    file.type === "message/rfc822" ||
    file.type === "text/plain" ||
    file.type === "text/csv" ||
    file.type === "application/msword" ||
    file.type === "application/rtf" ||
    file.type.includes("officedocument") ||
    file.type.includes("opendocument")
  );
}

export async function prepareTripPhoto(file: File, fallbackName = "photo"): Promise<File> {
  if (isPdfFile(file)) return file;
  const canvas = await decodeToCanvas(file);
  let quality = 0.85;
  let blob = await canvasToJpeg(canvas, quality);
  while (blob.size > MAX_BYTES && quality > 0.45) {
    quality = Math.max(0.45, quality - 0.12);
    blob = await canvasToJpeg(canvas, quality);
  }
  if (blob.size > 3_000_000) {
    throw new Error("Photo is still larger than 3 MB after scaling.");
  }
  const baseName = file.name.replace(/\.[^.]+$/, "") || fallbackName;
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
}
