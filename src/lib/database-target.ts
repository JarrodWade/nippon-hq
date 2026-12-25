// The Neon integration can inject the same DATABASE_URL into multiple Vercel
// environments. Both migrations and runtime queries must use the same policy.
export function databaseTarget(env: Record<string, string | undefined>) {
  if (env.VITEST === "true") return { url: "", migrationUrl: "", persistent: false };
  const preview = env.VERCEL_ENV === "preview";
  const shared = env.DATABASE_URL?.trim() || "";
  const direct = env.DATABASE_URL_UNPOOLED?.trim() || "";
  if (preview) {
    const url = env.PREVIEW_DATABASE_URL?.trim() || "";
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
