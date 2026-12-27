const EMAIL_TEXT_MAX = 200_000;

export function stripForwardPrefix(subject: string): string {
  return subject.trim().replace(/^(?:fwd:\s*)+/i, "").trim();
}

export function looksLikeEmailFile(name: string, mime: string): boolean {
  const lower = name.toLowerCase();
  return mime === "message/rfc822" || mime === "text/plain" || lower.endsWith(".eml") || lower.endsWith(".txt");
}

const HTML_TAG =
  /<\/?(?:html|head|body|div|p|br|span|table|thead|tbody|tfoot|tr|td|th|a|img|style|script|meta|link|ul|ol|li|h[1-6]|strong|em|b|i|u|font|center|blockquote|hr|pre)\b[^>]*>/i;

const FORWARD_DIVIDER =
  /^(?:-{3,}\s*(?:forwarded message|original message)\s*-{3,}|begin forwarded message:?|on\s+.+\s+wrote:)$/i;
const OUTLOOK_DIVIDER = /^_{5,}$/;
const MAIL_HEADER = /^(from|to|cc|bcc|date|sent|subject|reply-to|return-path|delivered-to|message-id)\s*:\s*(.*)$/i;
const ROUTING_ONLY_HEADER = /^(?:cc|bcc|sent|subject|reply-to|return-path|delivered-to|message-id)$/i;
const ADDRESS_HEADER = /^(?:from|to|cc|bcc|reply-to|return-path|delivered-to)$/i;

/** Remove forwarded-message header blocks (Gmail, Apple Mail, Outlook) without stripping ticket fields like "From: Tokyo". */
export function stripForwardedEmailHeaders(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i]!;
    const unquoted = rawLine.replace(/^(?:>\s*)+/, "");
    const trimmed = unquoted.trim();

    if (FORWARD_DIVIDER.test(trimmed)) {
      i += 1;
      while (i < lines.length && lines[i]!.replace(/^(?:>\s*)+/, "").trim() === "") i += 1;
      while (i < lines.length) {
        const next = lines[i]!.replace(/^(?:>\s*)+/, "");
        if (MAIL_HEADER.test(next.trim())) {
          i += 1;
          continue;
        }
        break;
      }
      continue;
    }

    if (OUTLOOK_DIVIDER.test(trimmed)) {
      let probe = i + 1;
      while (probe < lines.length && lines[probe]!.replace(/^(?:>\s*)+/, "").trim() === "") probe += 1;
      if (probe < lines.length && MAIL_HEADER.test(lines[probe]!.replace(/^(?:>\s*)+/, "").trim())) {
        i = probe;
        while (i < lines.length && MAIL_HEADER.test(lines[i]!.replace(/^(?:>\s*)+/, "").trim())) i += 1;
        continue;
      }
    }

    if (MAIL_HEADER.test(trimmed)) {
      let end = i;
      let hasEmailAddress = false;
      let hasRoutingOnly = false;
      while (end < lines.length) {
        const candidate = lines[end]!.replace(/^(?:>\s*)+/, "").trim();
        const match = candidate.match(MAIL_HEADER);
        if (!match) break;
        const name = match[1]!;
        const value = match[2] ?? "";
        if (ADDRESS_HEADER.test(name) && /@/.test(value)) hasEmailAddress = true;
        if (ROUTING_ONLY_HEADER.test(name)) hasRoutingOnly = true;
        end += 1;
      }
      const runLength = end - i;
      if (hasEmailAddress || (hasRoutingOnly && runLength >= 2)) {
        i = end;
        continue;
      }
    }

    out.push(unquoted);
    i += 1;
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Keep the subject and the plain body. Drop HTML tracking and remote images. */
export function parseSavedEmail(raw: string, filename = ""): { name: string; body: string } {
  const source = raw.replace(/^\uFEFF/, "").slice(0, EMAIL_TEXT_MAX);
  const split = source.search(/\r?\n\r?\n/);
  const headerBlock = split >= 0 ? source.slice(0, split) : "";
  const looksHeaded = /^(from|to|subject|date|mime-version|content-type):/im.test(headerBlock);
  const subject = looksHeaded ? headerValue(headerBlock, "subject") : "";
  let body = looksHeaded && split >= 0 ? source.slice(split).trim() : source.trim();
  if (/content-type:\s*text\/html/i.test(headerBlock) || HTML_TAG.test(body)) {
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
    .replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ");
}
