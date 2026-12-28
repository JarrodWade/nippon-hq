/** Same-app path only. Rejects protocol-relative, backslash, and off-site next values. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (typeof value !== "string" || !value) return fallback;
  const trimmed = value.trim();
  if (!isSameAppPath(trimmed)) return fallback;
  try {
    const decoded = decodeURIComponent(trimmed);
    if (!isSameAppPath(decoded)) return fallback;
  } catch {
    return fallback;
  }
  try {
    const url = new URL(trimmed, "https://nippon.local");
    if (url.origin !== "https://nippon.local") return fallback;
    const pathname = decodeURIComponent(url.pathname);
    if (/^\/(?:setup|unlock|sign-out|api|reset)(?:\/|$)/i.test(pathname)) return fallback;
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith("/") && !path.startsWith("//") ? path : fallback;
  } catch {
    return fallback;
  }
}

function isSameAppPath(value: string): boolean {
  if (/[\x00-\x1f\x7f]/.test(value)) return false;
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\") || value.includes("://")) return false;
  return true;
}
