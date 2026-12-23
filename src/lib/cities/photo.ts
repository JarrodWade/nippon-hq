const TIMEOUT_MS = 8_000;
const cache = new Map<string, { bytes: Buffer; mime: string; credit: string } | null>();

type Fetch = typeof fetch;

function allowedImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "thumb.wikimedia.org" || url.hostname === "upload.wikimedia.org");
  } catch {
    return false;
  }
}

/** Public Wikipedia lead photo for a city. Cached for this server process. */
export async function cityPhoto(
  name: string,
  fetchImpl: Fetch = fetch,
): Promise<{ bytes: Buffer; mime: string; credit: string } | null> {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (cache.has(key)) return cache.get(key) ?? null;

  try {
    const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.trim())}`;
    const summaryRes = await fetchImpl(summaryUrl, {
      headers: { "user-agent": "NipponHQ/2 (trip companion)", accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!summaryRes.ok) {
      cache.set(key, null);
      return null;
    }
    const summary = (await summaryRes.json()) as {
      thumbnail?: { source?: unknown };
      originalimage?: { source?: unknown };
    };
    const source =
      (typeof summary.thumbnail?.source === "string" && summary.thumbnail.source) ||
      (typeof summary.originalimage?.source === "string" && summary.originalimage.source) ||
      "";
    if (!allowedImageUrl(source)) {
      cache.set(key, null);
      return null;
    }
    const imageRes = await fetchImpl(source, {
      headers: { "user-agent": "NipponHQ/2 (trip companion)" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!imageRes.ok) {
      cache.set(key, null);
      return null;
    }
    const mime = imageRes.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
    if (!mime.startsWith("image/")) {
      cache.set(key, null);
      return null;
    }
    const bytes = Buffer.from(await imageRes.arrayBuffer());
    if (bytes.length === 0 || bytes.length > 1_500_000) {
      cache.set(key, null);
      return null;
    }
    const photo = { bytes, mime, credit: "Wikipedia" };
    cache.set(key, photo);
    return photo;
  } catch {
    return null;
  }
}

export function resetCityPhotoCacheForTests(): void {
  cache.clear();
}
