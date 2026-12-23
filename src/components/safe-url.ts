export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export type TextSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string };

const URL_TOKEN_RE = /https?:\/\/[^\s<>()]+/gi;

export function tokenizeTextWithUrls(text: string): TextSegment[] {
  if (!text) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, index) });
    }
    let token = match[0];
    let trailing = "";
    while (/[.,!?;:\]]$/.test(token)) {
      trailing = token.slice(-1) + trailing;
      token = token.slice(0, -1);
    }
    const href = safeHttpUrl(token);
    if (href) {
      segments.push({ type: "link", value: token, href });
    } else {
      segments.push({ type: "text", value: token });
    }
    if (trailing) {
      segments.push({ type: "text", value: trailing });
    }
    lastIndex = index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments;
}
