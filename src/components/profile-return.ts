/** Same-app path the profile back button may return to. Rejects off-site and profile loops. */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("://")) return null;
  if (trimmed === "/profile" || trimmed.startsWith("/profile?") || trimmed.startsWith("/profile/")) return null;
  return trimmed;
}

export function profileHref(from: string): string {
  const path = safeReturnPath(from);
  if (!path) return "/profile";
  return `/profile?return=${encodeURIComponent(path)}`;
}

export function currentAppPath(pathname: string, search: string): string {
  const query = search.startsWith("?") ? search.slice(1) : search;
  return query ? `${pathname}?${query}` : pathname;
}
