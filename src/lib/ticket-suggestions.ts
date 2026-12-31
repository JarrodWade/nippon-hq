import type { TripFolderDocument } from "./contract";
import { extractImportDates, isCalendarDate } from "./dates";
import { stripForwardPrefix } from "./email-text";

export type TicketSuggestion = {
  documentId: string;
  name: string;
  date: string | null;
  url: string | null;
  suggested: boolean;
  live: boolean;
};

const ticketWords = /\b(?:(?:e[- ]?)?tickets?|boarding[ -]?pass(?:es)?|admission|entry pass|qr(?:[ -]?code)?|barcodes?|vouchers?)\b|チケット|入場券|入館券|乗車券|搭乗券|電子券|整理券|QRコード/i;
const dynamic = /\b(?:rotat(?:ing|es)|dynamic|refresh(?:es)? every|screenshots? (?:are )?(?:not (?:accepted|valid)|won['’]t work)|app[- ]only)\b|スクリーンショット不可|アプリ限定/i;
const ticketFile = /^(?:image\/(?:jpeg|png|webp)|application\/pdf)$/;
const ignoreFile = /\b(?:logo|icon|banner|signature|footer|pixel|spacer|receipt|invoice)\b|領収書|請求書/i;
const words = (s: string) => s.replace(/_/g, " ");

export const TICKET_URL_MAX = 4096;
export function ticketUrl(raw: string): string | null {
  if (!/^https:\/\//i.test(raw) || raw.length > TICKET_URL_MAX || /[\s\\<>\x00-\x1f]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/\.$/, "");
    if (url.username || url.password || !host.includes(".") || /(?:\.local(?:host)?|\.\d+)$/i.test(host)
        || url.href.length > TICKET_URL_MAX) return null;
    return url.href;
  } catch { return null; }
}

// No link is resolved or fetched. A ticket-looking domain alone isn't enough:
// email footers often contain many unrelated links to the same vendor.
export function ticketLink(raw: string, label: string): string | null {
  const href = ticketUrl(raw);
  if (!href) return null;
  const { hostname, pathname, searchParams } = new URL(href);
  if (/^(?:click|trk|track|tracking|links?)\./i.test(hostname) ||
      /(?:unsubscribe|privacy|support|cancel|login|sign-in|redirect|\/track\b|\/click\b|\.(?:gif|png|jpe?g|webp|svg)$)/i.test(pathname) ||
      [...searchParams.keys()].some(key => /^(?:utm_.+|redirect|url|gclid|fbclid)$/i.test(key))) return null;
  const action = /(?:view|open|show|download|access|display|get|your|my)\b.{0,30}(?:ticket|boarding pass|qr|barcode|voucher)|チケット|電子券|入場券/i;
  return action.test(label) || ticketWords.test(words(pathname)) ? href : null;
}

const plainUrl = /https:\/\/[^\s<>"']+/gi;
function labeledLink(body: string, raw: string, index: number) {
  if (raw.length > TICKET_URL_MAX) return null;
  const context = body.slice(Math.max(0, index - 80), index).trim().split("\n").pop() ?? "";
  return ticketLink(raw.replace(/[.,;)]$/, ""), context);
}

export function plainTicketLink(body: string): string | null {
  for (const match of body.matchAll(plainUrl)) {
    const link = labeledLink(body, match[0], match.index);
    if (link) return link;
  }
  return null;
}

export function redactTicketLinks(text: string, savedUrl: string) {
  return text.replace(plainUrl, (raw, index) => {
    const url = ticketUrl(raw.replace(/[.,;)]$/, ""));
    return url === savedUrl || labeledLink(text, raw, index) ? "[ticket link]" : raw;
  });
}

// A timestamp on the upload or the purchase receipt isn't an event date.
// Keep ambiguous multi-date passes and yearless emails undated.
function printedDate(text: string): string | null {
  const dates = new Set<string>();
  for (const line of text.split("\n")) {
    if (!/20\d\d/.test(line) || /\b(?:issued|paid|purchase[d]?|booked|order date|sent|expire[sd]?|cancel)\b|購入日|発行日|予約日/i.test(line)) continue;
    for (const date of extractImportDates(line)) {
      if (line.includes(date.slice(0, 4))) dates.add(date);
    }
  }
  return dates.size === 1 ? [...dates][0] : null;
}

export function ticketFileHints(filename: string): { name: string; date: string | null } {
  const stem = words(filename.replace(/\.(?:pdf|jpe?g|png|webp|heic|heif)$/i, "")).trim();
  if (/^screenshot\b/i.test(stem)) return { name: "", date: null };
  const date = printedDate(stem);
  const name = (date ? stem.replace(date, "").replace(/^[ -]+|[ -]+$/g, "") : stem).trim();
  return { name: /^(?:img|image|screenshot|photo|attachment)(?:\s*\d+)?$/i.test(name) ? "" : name.slice(0, 100), date };
}

function hint(doc: TripFolderDocument, email?: TripFolderDocument) {
  const stem = stripForwardPrefix(doc.name).replace(/\.(?:pdf|jpe?g|png|webp)$/i, "");
  const subject = stripForwardPrefix(email?.name ?? "");
  const items = doc.extractedItems?.length ? doc.extractedItems : email?.extractedItems;
  const item = items?.length === 1 ? items[0] : null;
  const start = (item?.kind === "idea" ? item.checkIn ?? item.departAt : item?.departAt)?.slice(0, 10);
  const body = (email?.body ?? doc.body).replace(/https?:\/\/\S+/gi, " ");
  const name = doc.attachedLabel || item?.title || subject || ticketFileHints(stem).name || "Ticket";
  const text = [/^screenshot\b/i.test(words(stem)) ? "" : words(stem), subject, name, body].join("\n");
  const strong = ticketWords.test(words(stem)) || ticketWords.test(subject) || ticketWords.test(doc.attachedLabel || item?.title || "");
  return {
    documentId: doc.id,
    name: name.replace(/https?:\/\/\S+/gi, "").trim().slice(0, 100) || "Ticket",
    date: start && isCalendarDate(start) ? start : printedDate(text),
    suggested: !ignoreFile.test(words(stem)) && (strong || ticketWords.test(body) || doc.category === "activity" || item?.kind === "idea"),
    live: dynamic.test(text),
  };
}

/** Only called with the current user's private folder. Keep every eligible
 * file available for manual selection, including unrecognized screenshots. */
export function ticketSuggestions(documents: TripFolderDocument[]): TicketSuggestion[] {
  const emails = new Map(documents.filter(d => d.kind === "email" && d.sourceInboundId).map(d => [d.sourceInboundId, d]));
  const results: TicketSuggestion[] = [];
  for (const doc of documents) {
    if (doc.kind === "email") {
      const url = (doc.ticketUrl && ticketUrl(doc.ticketUrl)) || plainTicketLink(doc.body);
      if (url) results.push({ ...hint(doc), url, live: true, suggested: true });
    } else if (doc.imageId && ticketFile.test(doc.mime)) {
      results.push({ ...hint(doc, emails.get(doc.sourceInboundId)), url: null });
    }
  }
  return results;
}
