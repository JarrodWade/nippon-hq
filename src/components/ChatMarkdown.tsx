import { Fragment, memo, type ReactNode } from "react";

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "code"; value: string }
  | { type: "link"; label: string; href: string };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; start: number; items: string[] }
  | { type: "blockquote"; lines: string[] };

export function safeHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.username || url.password || /[\u0000-\u001f\u007f]/.test(raw)) return null;
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function siteNameFromUrl(href: string): string {
  try {
    const host = new URL(href).hostname.replace(/^www\./i, "");
    return host || "link";
  } catch {
    return "link";
  }
}

function trimUrlMatch(raw: string): { url: string; trailing: string } {
  const url = raw.replace(/[.,!?;:)]+$/, "");
  return { url, trailing: raw.slice(url.length) };
}

export function readableLinkLabel(label: string, href: string): string {
  const trimmed = label.trim();
  if (
    !trimmed ||
    /^\d+$/.test(trimmed) ||
    /^\[\[\d+\]\]$/.test(trimmed) ||
    /^https?:\/\//i.test(trimmed)
  ) {
    return siteNameFromUrl(href);
  }
  try {
    if (new URL(trimmed).href === new URL(href).href) {
      return siteNameFromUrl(href);
    }
  } catch {
    // Keep a human label that is not itself a URL.
  }
  return trimmed;
}

const CITATION_PAREN_RE =
  /\[\[(\d+)\]\]\s*\((https?:\/\/[^)\s]+)\)|\[(\d+)\]\((https?:\/\/[^)\s]+)\)/g;
const CITATION_BARE_RE = /\[\[(\d+)\]\]\s+(https?:\/\/[^\s<>]+)/g;
const CITATION_MARKER_RE = /\[\[\d+\]\]/g;

export function normalizeChatCitations(input: string): string {
  const withParenLinks = input.replace(CITATION_PAREN_RE, (full, _n1, url1, _n2, url2) => {
    const raw = String(url1 ?? url2 ?? "");
    const { url } = trimUrlMatch(raw);
    const safe = safeHttpUrl(url);
    if (!safe) return full;
    return `[${siteNameFromUrl(safe)}](${url})`;
  });
  const withBareLinks = withParenLinks.replace(CITATION_BARE_RE, (full, _n, rawUrl) => {
    const { url, trailing } = trimUrlMatch(String(rawUrl ?? ""));
    const safe = safeHttpUrl(url);
    if (!safe) return full;
    return `[${siteNameFromUrl(safe)}](${url})${trailing}`;
  });
  return withBareLinks.replace(CITATION_MARKER_RE, "").replace(/[ \t]{2,}/g, " ");
}

const INLINE_SOURCE =
  "`([^`\\n]+)`|\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)|\\*\\*([\\s\\S]+?)\\*\\*|__([\\s\\S]+?)__|(https?:\\/\\/[^\\s<>]+)|(?<!\\*)\\*(?!\\s)([^*\n]*?[^\\s*])\\*(?!\\*)";

export function parseInlineTokens(input: string): InlineToken[] {
  if (!input) return [];
  const source = normalizeChatCitations(input);
  const tokens: InlineToken[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === "text") {
      prev.value += value;
    } else {
      tokens.push({ type: "text", value });
    }
  };
  let lastIndex = 0;

  const regex = new RegExp(INLINE_SOURCE, "g");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      pushText(source.slice(lastIndex, match.index));
    }

    const [full, code, linkLabel, linkHref, boldStar, boldUnder, bareUrl, italic] = match;

    if (code !== undefined) {
      tokens.push({ type: "code", value: code });
    } else if (linkLabel !== undefined && linkHref !== undefined) {
      const safe = safeHttpUrl(linkHref);
      if (safe) {
        tokens.push({ type: "link", label: readableLinkLabel(linkLabel, safe), href: safe });
      } else {
        pushText(full);
      }
    } else if (boldStar !== undefined) {
      tokens.push({ type: "bold", children: parseInlineTokens(boldStar) });
    } else if (boldUnder !== undefined) {
      tokens.push({ type: "bold", children: parseInlineTokens(boldUnder) });
    } else if (bareUrl !== undefined) {
      const { url: trimmed, trailing } = trimUrlMatch(bareUrl);
      const safe = safeHttpUrl(trimmed);
      if (safe) {
        tokens.push({ type: "link", label: siteNameFromUrl(safe), href: safe });
      } else {
        pushText(trimmed);
      }
      if (trailing) {
        pushText(trailing);
      }
    } else if (italic !== undefined) {
      tokens.push({ type: "italic", children: parseInlineTokens(italic) });
    } else {
      pushText(full);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < source.length) {
    pushText(source.slice(lastIndex));
  }

  return tokens;
}

const HEADING_RE = /^(#{1,3})\s+(.+?)\s*$/;
const UL_RE = /^[-*•]\s+(.+)$/;
const OL_RE = /^(\d{1,9})\.\s+(.+)$/;
const QUOTE_RE = /^>\s?(.*)$/;

export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const headingMatch = HEADING_RE.exec(line.trim());
    if (headingMatch) {
      const level = Math.min(3, Math.max(1, headingMatch[1]!.length)) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2]! });
      i += 1;
      continue;
    }

    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = UL_RE.exec(lines[i]!);
        if (!m) break;
        items.push(m[1]!);
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    const ordered = OL_RE.exec(line);
    if (ordered) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = OL_RE.exec(lines[i]!);
        if (!m) break;
        items.push(m[2]!);
        i += 1;
      }
      blocks.push({ type: "ol", start: Number(ordered[1]), items });
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const m = QUOTE_RE.exec(lines[i]!);
        if (!m) break;
        quoteLines.push(m[1]!);
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i]!;
      if (!current.trim()) break;
      if (
        paragraphLines.length > 0 &&
        (HEADING_RE.test(current.trim()) ||
          UL_RE.test(current) ||
          OL_RE.test(current) ||
          QUOTE_RE.test(current))
      ) {
        break;
      }
      paragraphLines.push(current);
      i += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({ type: "paragraph", lines: paragraphLines });
    }
  }

  return blocks;
}

function renderInline(tokens: InlineToken[], keyPrefix: string, preview: boolean): ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case "text":
        return <Fragment key={key}>{token.value}</Fragment>;
      case "bold":
        return (
          <strong key={key} className="font-bold">
            {renderInline(token.children, key, preview)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic">
            {renderInline(token.children, key, preview)}
          </em>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded-md bg-current/10 px-1.5 py-0.5 font-mono text-[0.9em]"
          >
            {token.value}
          </code>
        );
      case "link":
        if (preview) return <Fragment key={key}>{token.label}</Fragment>;
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline decoration-current/45 underline-offset-2 hover:decoration-current"
          >
            {token.label}
          </a>
        );
    }
  });
}

function renderLines(lines: string[], keyPrefix: string, preview: boolean): ReactNode[] {
  return lines.map((line, idx) => (
    <Fragment key={`${keyPrefix}-l${idx}`}>
      {idx > 0 ? <br /> : null}
      {renderInline(parseInlineTokens(line), `${keyPrefix}-l${idx}`, preview)}
    </Fragment>
  ));
}

export const ChatMarkdown = memo(function ChatMarkdown({ text, preview = false }: { text: string; preview?: boolean }) {
  const blocks = parseMarkdownBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className="space-y-2.5 break-words">
      {blocks.map((block, idx) => {
        const key = `b${idx}`;
        switch (block.type) {
          case "heading": {
            const sizeClass =
              block.level === 1
                ? "text-[16.5px] font-extrabold tracking-tight"
                : block.level === 2
                  ? "text-[15.5px] font-bold tracking-tight"
                  : "text-[15px] font-bold";
            return (
              <p key={key} className={sizeClass}>
                {renderInline(parseInlineTokens(block.text), key, preview)}
              </p>
            );
          }
          case "paragraph":
            return <p key={key}>{renderLines(block.lines, key, preview)}</p>;
          case "ul":
            return (
              <ul key={key} className="list-disc space-y-1 pl-5">
                {block.items.map((item, i) => (
                  <li key={`${key}-i${i}`}>
                    {renderInline(parseInlineTokens(item), `${key}-i${i}`, preview)}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} start={block.start} className="list-decimal space-y-1 pl-5">
                {block.items.map((item, i) => (
                  <li key={`${key}-i${i}`}>
                    {renderInline(parseInlineTokens(item), `${key}-i${i}`, preview)}
                  </li>
                ))}
              </ol>
            );
          case "blockquote":
            return (
              <blockquote
                key={key}
                className="border-l-2 border-current/25 pl-3 opacity-85"
              >
                {renderLines(block.lines, key, preview)}
              </blockquote>
            );
        }
      })}
    </div>
  );
});
