/** Same-app path only. Rejects protocol-relative, backslash, and off-site next values. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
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
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith("/") && !path.startsWith("//") ? path : fallback;
  } catch {
    return fallback;
  }
}

function isSameAppPath(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\") || value.includes("://")) return false;
  return true;
}
