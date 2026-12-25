const EMAIL_TEXT_MAX = 200_000;

export function stripForwardPrefix(subject: string): string {
  return subject.trim().replace(/^(?:fwd:\s*)+/i, "").trim();
}

export function looksLikeEmailFile(name: string, mime: string): boolean {
  const lower = name.toLowerCase();
  return mime === "message/rfc822" || mime === "text/plain" || lower.endsWith(".eml") || lower.endsWith(".txt");
}

/** Keep the subject and the plain body. Drop HTML tracking and remote images. */
export function parseSavedEmail(raw: string, filename = ""): { name: string; body: string } {
  const source = raw.replace(/^\uFEFF/, "").slice(0, EMAIL_TEXT_MAX);
  const split = source.search(/\r?\n\r?\n/);
  const headerBlock = split >= 0 ? source.slice(0, split) : "";
  const looksHeaded = /^(from|to|subject|date|mime-version|content-type):/im.test(headerBlock);
  const subject = looksHeaded ? headerValue(headerBlock, "subject") : "";
  let body = looksHeaded && split >= 0 ? source.slice(split).trim() : source.trim();
  if (/content-type:\s*text\/html/i.test(headerBlock) || /<\/?[a-z][\s\S]*>/i.test(body)) {
    body = stripHtml(body);
  }
  body = stripRemoteImages(body).replace(/\n{3,}/g, "\n\n").trim().slice(0, EMAIL_TEXT_MAX);
  const fallback = filename.replace(/\.(eml|txt)$/i, "").trim() || "Saved email";
  return { name: (stripForwardPrefix(subject) || stripForwardPrefix(fallback) || "Saved email").slice(0, 160), body };
}

function headerValue(headers: string, name: string): string {
  const match = headers.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
  return match?.[1]?.replace(/\s+/g, " ").trim() ?? "";
}

function stripRemoteImages(value: string): string {
  return value
    .replace(/!\[[^\]]*]\(\s*https?:\/\/[^)]+\)/gi, " ")
    .replace(/https?:\/\/\S+\.(?:png|jpe?g|gif|webp|svg)(?:\?\S*)?/gi, " ");
}

function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/url\(\s*['"]?https?:\/\/[^)]+\)/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ");
}
