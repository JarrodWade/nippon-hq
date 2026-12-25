/** Live published app. Confirmation mail must open here, not on the Vercel deployment host. */
export const LIVE_APP_ORIGIN = "https://nippon-hq.apps.grok.bot";

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "local";
}

/** Origin for links members open from email or a shared invite. */
export function publicAppOrigin(request: Request): string {
  const url = new URL(request.url);
  if (isLocalHost(url.hostname)) return url.origin;
  return LIVE_APP_ORIGIN;
}
