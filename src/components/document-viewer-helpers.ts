import type { TripDocument, TripFolderDocument } from "@/lib/contract";
import { documentTypeLabel } from "@/lib/documents";

export const BOOTSTRAP_BODY_PREVIEW_MAX = 4000;
const DOCUMENT_TEXT_CACHE_MAX = 50;

export type ViewableDocument = {
  id: string;
  name: string;
  mime: string;
  url: string | null;
  kind?: "file" | "email";
  body?: string;
  attachedLabel?: string | null;
  documentId?: string;
};

export function folderDocToViewable(doc: TripFolderDocument): ViewableDocument {
  return {
    id: doc.id,
    name: doc.name,
    mime: doc.mime,
    url: doc.imageId ? `/api/images/${encodeURIComponent(doc.imageId)}` : null,
    kind: doc.kind,
    body: doc.body,
    attachedLabel: doc.attachedLabel,
    documentId: doc.id,
  };
}

export function tripDocToViewable(doc: TripDocument): ViewableDocument {
  return {
    id: doc.id,
    name: doc.name,
    mime: doc.mime,
    url: `/api/images/${encodeURIComponent(doc.id)}`,
    kind: "file",
  };
}

export function isPdfDocument(doc: Pick<ViewableDocument, "mime" | "name">): boolean {
  return doc.mime === "application/pdf" || doc.name.toLowerCase().endsWith(".pdf");
}

export function isCsvDocument(doc: Pick<ViewableDocument, "mime" | "name">): boolean {
  return doc.mime === "text/csv" || doc.name.toLowerCase().endsWith(".csv");
}

export function isEmailDocument(doc: Pick<ViewableDocument, "kind" | "mime">): boolean {
  return doc.kind === "email" || doc.mime === "message/rfc822";
}

export function isTextFileDocument(doc: Pick<ViewableDocument, "kind" | "mime" | "name">): boolean {
  if (isEmailDocument(doc) || isCsvDocument(doc)) return false;
  return doc.mime === "text/plain" || doc.name.toLowerCase().endsWith(".txt");
}

/**
 * Returns true only when an email document's in-memory body from bootstrap is
 * missing or truncated at the 4,000-character preview cap and needs a fetch
 * from `/api/documents/[id]`.
 */
export function shouldFetchEmailBody(
  doc: Pick<ViewableDocument, "kind" | "body" | "documentId">,
): boolean {
  if (doc.kind !== "email" || !doc.documentId) return false;
  if (typeof doc.body === "string" && doc.body.length > 0 && doc.body.length < BOOTSTRAP_BODY_PREVIEW_MAX) {
    return false;
  }
  return true;
}

export function isIosWebKit(
  userAgent?: string,
  platform?: string,
  maxTouchPoints?: number,
): boolean {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const plat = platform ?? (typeof navigator !== "undefined" ? navigator.platform : "");
  const touchPoints =
    maxTouchPoints ?? (typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0);
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  if (plat === "MacIntel" && touchPoints > 1) return true;
  return false;
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const matchStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    typeof navigator !== "undefined" &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return Boolean(matchStandalone || iosStandalone);
}

export function downloadUrlFor(url: string): string {
  if (url.startsWith("blob:")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}download=1`;
}

export type DocumentBadgeInfo = {
  shortLabel: string;
  label: string;
  badgeClass: string;
};

export function documentBadgeInfo(doc: {
  kind?: string;
  mime: string;
  name?: string;
}): DocumentBadgeInfo {
  const label = documentTypeLabel(doc);
  const lowerName = (doc.name ?? "").toLowerCase();

  if (doc.mime === "application/pdf" || lowerName.endsWith(".pdf")) {
    return {
      shortLabel: "PDF",
      label: "PDF",
      badgeClass: "border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]",
    };
  }
  if (doc.kind === "email" || doc.mime === "message/rfc822" || doc.mime === "text/plain") {
    return {
      shortLabel: doc.kind === "email" || doc.mime === "message/rfc822" ? "MAIL" : "TXT",
      label: doc.kind === "email" || doc.mime === "message/rfc822" ? "Email" : "Text",
      badgeClass: "border-[var(--osaka)]/35 bg-[var(--osaka)]/12 text-[var(--osaka)]",
    };
  }
  if (doc.mime.startsWith("image/")) {
    return {
      shortLabel: "IMG",
      label: "Photo",
      badgeClass: "border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber-ink)]",
    };
  }
  if (doc.mime === "text/csv" || lowerName.endsWith(".csv")) {
    return {
      shortLabel: "CSV",
      label: "CSV",
      badgeClass: "border-[var(--rail-green)]/35 bg-[var(--success-bg)] text-[var(--rail-green)]",
    };
  }
  if (doc.mime.includes("sheet") || lowerName.endsWith(".xlsx")) {
    return {
      shortLabel: "XLS",
      label: "Sheet",
      badgeClass: "border-[var(--rail-green)]/35 bg-[var(--success-bg)] text-[var(--rail-green)]",
    };
  }
  if (
    doc.mime.includes("word") ||
    doc.mime === "application/msword" ||
    doc.mime.includes("rtf") ||
    doc.mime.includes("opendocument")
  ) {
    return {
      shortLabel: "DOC",
      label: "Doc",
      badgeClass: "border-[var(--kyoto)]/35 bg-[var(--kyoto)]/15 text-[var(--kyoto)]",
    };
  }
  return {
    shortLabel: "FILE",
    label,
    badgeClass: "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)]",
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const textCache = new Map<string, string>();

export function getCachedDocumentText(key: string): string | undefined {
  return textCache.get(key);
}

export function setCachedDocumentText(key: string, value: string): void {
  if (textCache.has(key)) textCache.delete(key);
  textCache.set(key, value);
  if (textCache.size > DOCUMENT_TEXT_CACHE_MAX) {
    const oldest = textCache.keys().next().value;
    if (oldest !== undefined) textCache.delete(oldest);
  }
}

export function clearDocumentTextCache(): void {
  textCache.clear();
}
