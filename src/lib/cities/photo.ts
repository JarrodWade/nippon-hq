import { BoundedMap } from "../weather/open-meteo";

const TIMEOUT_MS = 8_000;
const cache = new BoundedMap<CityPhoto | null>(40);

type Fetch = typeof fetch;

export type CityPhotoCredit = {
  author: string;
  license: string;
  licenseUrl: string | null;
  fileUrl: string | null;
};

export type CityPhoto = {
  bytes: Buffer;
  mime: string;
  credit: CityPhotoCredit;
};

function allowedImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "thumb.wikimedia.org" || url.hostname === "upload.wikimedia.org");
  } catch {
    return false;
  }
}

function allowedPageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "commons.wikimedia.org" ||
        url.hostname === "creativecommons.org" ||
        url.hostname === "www.creativecommons.org")
    );
  } catch {
    return false;
  }
}

export function fileNameFromUrl(value: string): string | null {
  try {
    const parts = new URL(value).pathname.split("/").filter(Boolean);
    const thumb = parts.indexOf("thumb");
    const raw = thumb >= 0 ? parts[thumb + 3] : parts[parts.length - 1];
    return raw ? decodeURIComponent(raw) : null;
  } catch {
    return null;
  }
}

export function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function metaValue(meta: Record<string, { value?: unknown }>, key: string): unknown {
  return meta[key]?.value;
}

async function readCredit(source: string, fetchImpl: Fetch): Promise<CityPhotoCredit> {
  const fileName = fileNameFromUrl(source);
  const fallback: CityPhotoCredit = {
    author: "Wikimedia Commons",
    license: "See file page",
    licenseUrl: null,
    fileUrl: fileName ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName)}` : null,
  };
  if (!fileName) return fallback;
  try {
    const api =
      "https://commons.wikimedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        titles: `File:${fileName}`,
        prop: "imageinfo",
        iiprop: "extmetadata|url",
        format: "json",
      });
    const res = await fetchImpl(api, {
      headers: { "user-agent": "NipponHQ/2 (trip companion)", accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { imageinfo?: { descriptionurl?: unknown; extmetadata?: Record<string, { value?: unknown }> }[] }> };
    };
    const page = Object.values(data.query?.pages ?? {})[0];
    const info = page?.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    const author = plainText(metaValue(meta, "Artist")) || fallback.author;
    const license = plainText(metaValue(meta, "LicenseShortName")) || fallback.license;
    const licenseUrlRaw = metaValue(meta, "LicenseUrl");
    const fileUrlRaw = info?.descriptionurl;
    const licenseUrl =
      typeof licenseUrlRaw === "string" && allowedPageUrl(licenseUrlRaw.replace(/^http:/, "https:"))
        ? licenseUrlRaw.replace(/^http:/, "https:")
        : null;
    const fileUrl = typeof fileUrlRaw === "string" && allowedPageUrl(fileUrlRaw) ? fileUrlRaw : fallback.fileUrl;
    return { author, license, licenseUrl, fileUrl };
  } catch {
    return fallback;
  }
}

/** Public Wikipedia lead photo for a city. Cached for this server process. */
export async function cityPhoto(name: string, fetchImpl: Fetch = fetch): Promise<CityPhoto | null> {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (cache.has(key)) return cache.get(key) ?? null;
  // A previous miss stays cached; a photo whose credit lookup failed is fetched again.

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
    const photo = { bytes, mime, credit: await readCredit(source, fetchImpl) };
    // Keep a failed credit lookup out of the cache so the next tap can try again.
    if (photo.credit.license !== "See file page") cache.set(key, photo);
    return photo;
  } catch {
    return null;
  }
}

export function resetCityPhotoCacheForTests(): void {
  cache.clear();
}
