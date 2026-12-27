// pg 8 treats these modes as verify-full unless libpq semantics were explicitly
// requested. Pin that behavior before pg 9 changes it. Keep the authority and
// other query fields verbatim, including pool routing and certificate paths.
function connectionUrl(value?: string): string {
  const raw = value?.trim() ?? "";
  const parts = /^(postgres(?:ql)?:\/\/[^?#]*\?)([^#]*)(#.*)?$/i.exec(raw);
  if (!parts) return raw;
  const [, prefix, query, fragment = ""] = parts;
  const fields = query.split("&");
  const options = fields.map(field => new URLSearchParams("?" + field));
  // Like pg-connection-string, use the last occurrence of a repeated option.
  if (options.findLast(option => option.has("uselibpqcompat"))?.get("uselibpqcompat") === "true") return raw;
  const index = options.findLastIndex(option => option.has("sslmode"));
  const mode = options[index]?.get("sslmode");
  if (mode !== "prefer" && mode !== "require" && mode !== "verify-ca") return raw;
  fields[index] = "sslmode=verify-full";
  return prefix + fields.join("&") + fragment;
}

// The Neon integration can inject the same DATABASE_URL into multiple Vercel
// environments. Both migrations and runtime queries must use the same policy.
export function databaseTarget(env: Record<string, string | undefined>) {
  if (env.VITEST === "true") return { url: "", migrationUrl: "", persistent: false };
  const preview = env.VERCEL_ENV === "preview";
  const shared = connectionUrl(env.DATABASE_URL);
  const direct = connectionUrl(env.DATABASE_URL_UNPOOLED);
  if (preview) {
    const url = connectionUrl(env.PREVIEW_DATABASE_URL);
    if (url && [shared, direct].includes(url)) {
      throw new Error("PREVIEW_DATABASE_URL must point to an isolated preview database.");
    }
    return { url, migrationUrl: url, persistent: true };
  }
  return {
    url: shared,
    migrationUrl: shared ? direct || shared : "",
    persistent: env.VERCEL_ENV === "production" || Boolean(env.CURSOR_APP_ID?.trim()),
  };
}
