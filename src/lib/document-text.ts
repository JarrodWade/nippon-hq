/**
 * Per-document text cleaning for booking emails and PDFs.
 * Keeps up to 40,000 characters per single booking document while stripping
 * alt-text boilerplate, tracking URLs, invisible characters, and excess whitespace.
 *
 * WhatsApp chat exports remain on the 4,000-character tail slicer in whatsapp-export.ts.
 */

export const BOOKING_TEXT_MAX = 40_000;

export type PreparedBookingText = {
  text: string;
  charCount: number;
  originalLength: number;
  truncated: boolean;
};

const INVISIBLE_CHARS = /[\u200B-\u200F\u202A-\u202E\u00AD\uFEFF]/g;
const IMAGE_ALT_PLACEHOLDER = /\[image:\s*[\s\S]*?\]/gi;
const CID_REF = /\[cid:[^\]]*\]/gi;
const TRACKING_HOSTS =
  /(?:click|links?|track(?:ing)?|email|mail|go|trk|r|t|e)\.|mandrillapp\.com|sendgrid\.net|awstrack\.me|list-manage\.com|safelinks\.protection\.outlook\.com|mailchi\.mp|mkt\.|exacttarget\.com|salesforce\.com|doubleclick\.net|google-analytics\.com|bit\.ly|lnks\.gd/i;
const TRACKING_PARAMS =
  /^(?:utm_[a-z0-9_]+|mc_[a-z0-9_]+|trk[a-z0-9_]*|gclid|fbclid|msclkid|dclid|s_kwcid|ef_id|cid|clickid|campaign_id|email_id|recipient_id|mi_[a-z0-9_]+|elq[a-z0-9_]*|hsa_[a-z0-9_]+|mkt_tok|oly_[a-z0-9_]+|vero_[a-z0-9_]+|_hs[a-z0-9_]+)$/i;

const FOOTER_MARKERS = [
  /^\s*(?:unsubscribe|manage\s+(?:your\s+)?(?:email\s+)?preferences|email\s+preferences)\b/i,
  /^\s*(?:privacy\s+policy|terms\s+(?:and|&)\s+conditions|legal\s+notice|confidentiality\s+notice)\b/i,
  /^\s*(?:this\s+(?:email|message)\s+was\s+sent\s+to|you\s+are\s+receiving\s+this\s+email|please\s+do\s+not\s+reply\s+to\s+this\s+(?:email|automated\s+message))/i,
  /^\s*(?:copyright\s*©|©\s*20\d{2}|all\s+rights\s+reserved)\b/i,
];

function cleanUrl(rawUrl: string): string {
  const trailing = rawUrl.match(/[),.;:!?]+$/)?.[0] ?? "";
  const candidate = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return candidate.length > 120 ? "" : rawUrl;
  }
  if (TRACKING_HOSTS.test(parsed.hostname)) {
    return "";
  }
  const kept = new URLSearchParams();
  let hadTracking = false;
  for (const [k, v] of parsed.searchParams.entries()) {
    if (TRACKING_PARAMS.test(k) || v.length > 80) {
      hadTracking = true;
      continue;
    }
    kept.append(k, v);
  }
  if (candidate.length > 140) {
    // Drop long encoded redirect URLs while keeping readable short booking links.
    if (hadTracking || parsed.pathname.length > 80 || parsed.search.length > 60) {
      return "";
    }
  }
  if (!hadTracking) return rawUrl;
  parsed.search = kept.toString();
  const rebuilt = parsed.toString();
  return rebuilt.length > 140 ? "" : `${rebuilt}${trailing}`;
}

function stripUrlsAndBoilerplate(raw: string): string {
  let text = raw
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE_CHARS, "")
    .replace(IMAGE_ALT_PLACEHOLDER, " ")
    .replace(CID_REF, " ");

  // Remove angle-bracketed URLs like <https://tracking.example/...> when they are tracking/long URLs.
  text = text.replace(/<\s*(https?:\/\/[^>\s]+)\s*>/gi, (_match, url: string) => {
    const cleaned = cleanUrl(url);
    return cleaned ? cleaned : "";
  });

  // Clean bare URLs.
  text = text.replace(/https?:\/\/[^\s<>]+/gi, (url) => cleanUrl(url));

  // Normalize forwarded quote markers (`> text`) and collapse line whitespace.
  const lines = text.split("\n").map((line) => {
    const unquoted = line.replace(/^\s*(?:>\s*)+/, "");
    return unquoted.replace(/[ \t]{2,}/g, " ").trim();
  });

  // Drop empty/separator-only noise lines while keeping paragraph breaks.
  const compacted: string[] = [];
  let blankRun = 0;
  for (const line of lines) {
    if (!line || /^[-=_*•·|]{4,}$/.test(line)) {
      blankRun += 1;
      if (blankRun <= 1 && compacted.length > 0) compacted.push("");
      continue;
    }
    blankRun = 0;
    compacted.push(line);
  }

  return compacted.join("\n").trim();
}

function trimLegalFooterIfNeeded(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const lines = text.split("\n");
  // Only cut footers that begin in the latter half of the document so headers/disclaimers at the top are preserved.
  const minCutOffset = Math.floor(text.length * 0.45);
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (offset >= minCutOffset && FOOTER_MARKERS.some((re) => re.test(line))) {
      const candidate = lines.slice(0, i).join("\n").trim();
      if (candidate.length > 0) return candidate;
    }
    offset += line.length + 1;
  }
  return text;
}

/**
 * Prepare a single booking document (email or PDF text) for extraction.
 * Preserves up to `maxChars` (default 40,000) characters and records whether truncation occurred.
 */
export function prepareBookingDocumentText(raw: string, maxChars = BOOKING_TEXT_MAX): PreparedBookingText {
  const originalLength = raw.length;
  const cleaned = stripUrlsAndBoilerplate(raw);
  const withoutFooter = trimLegalFooterIfNeeded(cleaned, maxChars);
  if (withoutFooter.length <= maxChars) {
    return {
      text: withoutFooter,
      charCount: withoutFooter.length,
      originalLength,
      truncated: false,
    };
  }
  const sliced = withoutFooter.slice(0, maxChars).trimEnd();
  return {
    text: sliced,
    charCount: sliced.length,
    originalLength,
    truncated: true,
  };
}

/** Minimize contact and ID details on the model copy only. */
export function modelBookingText(text: string) {
  return text
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+/gi, "[link]")
    .replace(/^[^\n]{0,16}(?:パスポート|旅券|電話|携帯電話|護照|护照|電話號碼|电话号码|手機|手机)(?:番号|號碼|号码|號|号)?[ \t]*[:：#].*$/gm, "")
    .replace(/^(?:from|to|cc|bcc|reply-to|sent|message-id):[^\n]*@[^\n]*$/gim, "")
    .replace(/^[^\n]{0,20}\b(?:passport|credit card|phone|mobile|billing address|membership ID)\b\s*(?:number|no\.?)?\s*[:#：].*$/gim, "")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]");
}
