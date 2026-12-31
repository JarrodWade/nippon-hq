"use client";

import { useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { apiJson } from "./api";
import {
  documentBadgeInfo,
  downloadUrlFor,
  getCachedDocumentText,
  isCsvDocument,
  isEmailDocument,
  isIosWebKit,
  isPdfDocument,
  isStandalonePwa,
  isTextFileDocument,
  setCachedDocumentText,
  shouldFetchEmailBody,
  type ViewableDocument,
} from "./document-viewer-helpers";
import { enterModal } from "./modal-stack";
import { ModalSheet, SafeLinkedText } from "./StationBadge";

export { folderDocToViewable, tripDocToViewable, type ViewableDocument } from "./document-viewer-helpers";

function useAttachmentSwipe(enabled: boolean, previous: () => void, next: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      start.current = enabled && e.touches.length === 1 && t.clientX > 24 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchCancel() { start.current = null; },
    onTouchEnd(e: TouchEvent) {
      const origin = start.current;
      start.current = null;
      if (!origin || !enabled || e.touches.length) return;
      const dx = e.changedTouches[0].clientX - origin.x;
      const dy = e.changedTouches[0].clientY - origin.y;
      if (Math.abs(dx) > 52 && Math.abs(dx) > 1.5 * Math.abs(dy)) (dx < 0 ? next : previous)();
    },
  };
}

function useViewerDialog(opener?: HTMLElement | null) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const layer = enterModal(dialog, opener);
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      layer.leave();
    };
  }, [opener]);
  return { dialogRef, closeRef };
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function shareOrDownloadFile(url: string, filename: string, mime: string): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const response = await fetch(url, { credentials: "same-origin" });
      if (response.ok) {
        const blob = await response.blob();
        const file = new File([blob], filename || "document", { type: blob.type || mime });
        const canShareFiles =
          typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
        if (canShareFiles) {
          await navigator.share({ files: [file], title: filename });
          return;
        }
      }
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return;
    // Fall through to attachment download.
  }
  const link = document.createElement("a");
  link.href = downloadUrlFor(url);
  link.download = filename || "";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

const PDF_MAX_RENDER_PAGES = 30;

function PdfLightbox({
  doc,
  index,
  total,
  onPrev,
  onNext,
  opener,
  onClose,
}: {
  doc: ViewableDocument;
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  opener?: HTMLElement | null;
  onClose: () => void;
}) {
  const { dialogRef, closeRef } = useViewerDialog(opener);
  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [renderedCount, setRenderedCount] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const swipe = useAttachmentSwipe(total > 1 && !zoomed, onPrev, onNext);

  useEffect(() => {
    const container = pagesContainerRef.current;
    if (!container || !doc.url) return;

    const controller = new AbortController();
    let cancelled = false;
    let destroyPdf: (() => Promise<void> | void) | null = null;

    setLoading(true);
    setError(null);
    setPageCount(0);
    setRenderedCount(0);
    container.innerHTML = "";

    void (async () => {
      try {
        const res = await fetch(doc.url!, {
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Could not load PDF");
        const data = new Uint8Array(await res.arrayBuffer());
        if (cancelled) return;

        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({
          data,
          cMapPacked: true,
        });
        destroyPdf = () => loadingTask.destroy();
        const pdfDoc = await loadingTask.promise;
        if (cancelled) return;

        const totalPages = Math.min(pdfDoc.numPages, PDF_MAX_RENDER_PAGES);
        setPageCount(pdfDoc.numPages);

        const availableWidth = Math.max(260, container.clientWidth - 24);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const zoomFactor = zoomed ? 1.75 : 1;

        for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) break;
          const baseViewport = page.getViewport({ scale: 1 });
          const cssScale = (availableWidth / baseViewport.width) * zoomFactor;
          const renderViewport = page.getViewport({ scale: cssScale * dpr });

          const wrapper = document.createElement("div");
          wrapper.className = "mx-auto overflow-hidden rounded-xl bg-white shadow-md";
          wrapper.style.width = `${Math.round(baseViewport.width * cssScale)}px`;

          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          canvas.style.width = `${Math.round(baseViewport.width * cssScale)}px`;
          canvas.style.height = `${Math.round(baseViewport.height * cssScale)}px`;
          canvas.style.display = "block";
          canvas.setAttribute("aria-label", `Page ${pageNum} of ${pdfDoc.numPages}`);

          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          wrapper.appendChild(canvas);
          container.appendChild(wrapper);

          await page.render({ canvas, canvasContext: ctx, viewport: renderViewport }).promise;
          if (!cancelled) setRenderedCount(pageNum);
        }

        if (!cancelled) setLoading(false);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === "AbortError")) return;
        setError("Could not render this PDF in-app. You can save it to open in Files or another app.");
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (destroyPdf) void Promise.resolve(destroyPdf()).catch(() => undefined);
    };
  }, [doc.id, doc.url, retryTick, zoomed]);

  const handleSave = async () => {
    if (!doc.url || saving) return;
    setSaving(true);
    try {
      await shareOrDownloadFile(doc.url, doc.name || "document.pdf", "application/pdf");
    } finally {
      setSaving(false);
    }
  };

  const statusText = error
    ? "Preview unavailable"
    : pageCount > 0
      ? loading
        ? `Rendering ${renderedCount}/${Math.min(pageCount, PDF_MAX_RENDER_PAGES)}…`
        : `${pageCount} ${pageCount === 1 ? "page" : "pages"}`
      : "Loading…";

  return (
    <dialog
      ref={dialogRef}
      aria-label={doc.name || "PDF viewer"}
      {...swipe}
      className="fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-black/95 p-0 text-white backdrop:bg-black"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {/* Safe-area top bar with unmistakable Done close button */}
      <header
        className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/85 px-3.5 pb-2.5 backdrop-blur-md"
        style={{ paddingTop: "calc(0.75rem + var(--app-safe-top))" }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex shrink-0 items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white/90">
            PDF
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{doc.name}</p>
            <p className="truncate text-[11px] tabular-nums text-white/65">
              {[total > 1 ? `${index + 1} of ${total}` : null, statusText].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {doc.url ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex min-h-[44px] items-center rounded-full border border-white/25 bg-white/10 px-3.5 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          ) : null}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-white px-4 text-xs font-bold text-black shadow-md transition active:scale-95"
          >
            <span aria-hidden="true">×</span>
            <span>Done</span>
          </button>
        </div>
      </header>

      {/* Scrollable multi-page canvas viewport */}
      <div className="relative flex-1 overflow-auto p-3">
        {error ? (
          <div className="mx-auto mt-10 max-w-xs rounded-2xl border border-white/15 bg-white/10 p-5 text-center">
            <p className="text-sm font-bold text-white">Could not load PDF</p>
            <p className="mt-1 text-xs leading-relaxed text-white/75">{error}</p>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRetryTick((n) => n + 1)}
                className="min-h-[44px] rounded-xl bg-white px-4 text-xs font-bold text-black"
              >
                Retry
              </button>
              {doc.url ? (
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-white/25 px-3.5 text-xs font-semibold text-white"
                >
                  Save PDF
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {loading && pageCount === 0 && !error ? (
          <div
            role="status"
            aria-busy="true"
            className="flex flex-col items-center justify-center gap-2 py-16 text-center"
          >
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/25 border-t-white" />
            <p className="text-xs font-medium text-white/75">Loading PDF…</p>
          </div>
        ) : null}
        <div ref={pagesContainerRef} className="space-y-3 pb-4" />
        {pageCount > PDF_MAX_RENDER_PAGES ? (
          <p className="pb-4 text-center text-xs text-white/65">
            Showing first {PDF_MAX_RENDER_PAGES} of {pageCount} pages. Tap Save to view all pages.
          </p>
        ) : null}
      </div>

      {/* Safe-area bottom bar */}
      <footer
        className="z-20 flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-black/85 px-4 pt-2.5 backdrop-blur-md"
        style={{ paddingBottom: "calc(0.75rem + var(--app-safe-bottom))" }}
      >
        <div className="flex items-center gap-2">
          {total > 1 ? (
            <>
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous attachment"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition active:scale-95"
              >
                ← Prev
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next attachment"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition active:scale-95"
              >
                Next →
              </button>
            </>
          ) : (
            <span className="text-xs text-white/60">
              {zoomed ? "Scroll to pan" : "Scroll for all pages"}
            </span>
          )}
        </div>
        {!error ? (
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold tabular-nums text-white transition active:scale-95"
          >
            {zoomed ? "Fit 1×" : "Zoom 1.75×"}
          </button>
        ) : null}
      </footer>
    </dialog>
  );
}

function ImageLightbox({
  onAddTicket,
  doc,
  index,
  total,
  onPrev,
  onNext,
  opener,
  onClose,
}: {
  onAddTicket?: () => void;
  doc: ViewableDocument;
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  opener?: HTMLElement | null;
  onClose: () => void;
}) {
  const { dialogRef, closeRef } = useViewerDialog(opener);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [standalone] = useState(() => isStandalonePwa());
  const swipe = useAttachmentSwipe(total > 1 && !zoomed, onPrev, onNext);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setZoomed(false);
  }, [doc.id, doc.url, retryTick]);

  useEffect(() => {
    if (total <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total, onPrev, onNext]);

  const imgSrc = doc.url
    ? retryTick > 0 && !doc.url.startsWith("blob:")
      ? `${doc.url}${doc.url.includes("?") ? "&" : "?"}retry=${retryTick}`
      : doc.url
    : null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={doc.name || "Photo preview"}
      {...swipe}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-black/95 p-0 text-white backdrop:bg-black"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {/* Safe-area translucent top bar */}
      <header
        className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/75 px-3.5 pb-2.5 backdrop-blur-md"
        style={{ paddingTop: "calc(0.75rem + var(--app-safe-top))" }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex shrink-0 items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white/90">
            Photo
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{doc.name}</p>
            {total > 1 || doc.attachedLabel ? (
              <p className="truncate text-[11px] text-white/65">
                {[total > 1 ? `${index + 1} of ${total}` : null, doc.attachedLabel ? `On ${doc.attachedLabel}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {doc.url ? (
            standalone ? (
              <button
                type="button"
                onClick={() => void shareOrDownloadFile(doc.url!, doc.name || "photo", doc.mime)}
                className="inline-flex min-h-[38px] items-center rounded-full border border-white/20 bg-black/60 px-3 text-xs font-semibold text-white transition active:scale-95"
              >
                Save
              </button>
            ) : (
              <a
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center rounded-full border border-white/20 bg-black/60 px-3 text-xs font-semibold text-white transition active:scale-95"
              >
                Original ↗
              </a>
            )
          ) : null}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/70 text-lg font-bold text-white shadow-md transition active:scale-95"
          >
            ×
          </button>
        </div>
      </header>

      {/* Main image stage with tap-to-zoom and pan */}
      <div
        className={`relative flex-1 ${
          zoomed
            ? "overflow-auto p-4"
            : "flex items-center justify-center overflow-hidden p-3"
        }`}
        onClick={(event) => {
          if (event.target === event.currentTarget && !zoomed) onClose();
        }}
      >
        {!imgSrc || failed ? (
          <div className="mx-auto max-w-xs rounded-2xl border border-white/15 bg-white/10 p-5 text-center">
            <p className="text-sm font-bold text-white">Could not load photo</p>
            <p className="mt-1 text-xs text-white/70">
              Check your connection or open the original file directly.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {doc.url ? (
                <button
                  type="button"
                  onClick={() => setRetryTick((n) => n + 1)}
                  className="min-h-[40px] rounded-xl bg-white px-4 text-xs font-bold text-black"
                >
                  Retry
                </button>
              ) : null}
              {doc.url ? (
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-white/25 px-3.5 text-xs font-semibold text-white"
                >
                  Open original ↗
                </a>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {!loaded ? (
              <div
                aria-busy="true"
                className="pointer-events-none absolute inset-6 flex items-center justify-center"
              >
                <div className="h-52 w-64 animate-pulse rounded-2xl bg-white/10" />
              </div>
            ) : null}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={`${doc.id}-${retryTick}`}
              src={imgSrc}
              alt={doc.name}
              decoding="async"
              onLoad={() => setLoaded(true)}
              onError={() => {
                setLoaded(true);
                setFailed(true);
              }}
              onClick={() => setZoomed((z) => !z)}
              className={`transition-opacity duration-200 select-none ${
                loaded ? "opacity-100" : "opacity-0"
              } ${
                zoomed
                  ? "mx-auto w-[190%] max-w-none cursor-zoom-out rounded-lg"
                  : "max-h-full max-w-full cursor-zoom-in rounded-xl object-contain"
              }`}
            />
          </>
        )}
      </div>

      {/* Bottom controls: zoom toggle + multi-item navigation */}
      <footer
        className="z-20 flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-black/75 px-4 pt-2.5 backdrop-blur-md"
        style={{ paddingBottom: "calc(0.75rem + var(--app-safe-bottom))" }}
      >
        <div className="flex items-center gap-2">
          {total > 1 ? (
            <>
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous attachment"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition active:scale-95"
              >
                ← Prev
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next attachment"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition active:scale-95"
              >
                Next →
              </button>
            </>
          ) : onAddTicket && imgSrc && !failed ? (
            <button type="button" className="min-h-11 rounded-full bg-white px-4 text-sm font-bold text-black"
              onClick={onAddTicket}>Add as ticket</button>
          ) : (
            <span className="text-xs text-white/60">
              {zoomed ? "Scroll to pan · tap to fit" : "Tap image to zoom"}
            </span>
          )}
        </div>
        {imgSrc && !failed ? (
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="inline-flex min-h-[40px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold tabular-nums text-white transition active:scale-95"
          >
            {zoomed ? "Fit 1×" : "Zoom 2×"}
          </button>
        ) : null}
      </footer>
    </dialog>
  );
}

function SheetDocumentBody({
  doc,
}: {
  doc: ViewableDocument;
}) {
  const badge = documentBadgeInfo(doc);
  const isPdf = isPdfDocument(doc);
  const isEmail = isEmailDocument(doc);
  const isCsv = isCsvDocument(doc);
  const isTextFile = isTextFileDocument(doc);
  const isTextLike = isEmail || isCsv || isTextFile;
  const cacheKey = isEmail && doc.documentId ? `email:${doc.documentId}` : doc.url ? `file:${doc.url}` : null;

  const [ios] = useState(() => isIosWebKit());
  const [forceInlinePdf, setForceInlinePdf] = useState(false);
  const [pdfLoaded, setPdfLoaded] = useState(false);
  const [copied, setCopied] = useState(false);

  const initialText = (() => {
    if (!isTextLike) return null;
    if (cacheKey) {
      const cached = getCachedDocumentText(cacheKey);
      if (cached !== undefined) return cached;
    }
    if (isEmail && typeof doc.body === "string" && doc.body.length > 0) {
      return doc.body;
    }
    return null;
  })();

  const needsFetch = (() => {
    if (!isTextLike) return false;
    if (cacheKey && getCachedDocumentText(cacheKey) !== undefined) return false;
    if (isEmail) return shouldFetchEmailBody(doc);
    return Boolean(doc.url);
  })();

  const [content, setContent] = useState<string | null>(initialText);
  const [loadingFull, setLoadingFull] = useState<boolean>(needsFetch);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!needsFetch) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };

    const load = async () => {
      if (isEmail && doc.documentId) {
        const res = await apiJson<{ document: TripFolderDocument }>(
          `/api/documents/${encodeURIComponent(doc.documentId)}`,
          options,
        );
        return res.document.body;
      }
      if (!doc.url) throw new Error("File unavailable");
      const response = await fetch(doc.url, options);
      if (!response.ok) throw new Error("File unavailable");
      return (await response.text()).slice(0, 200_000);
    };

    void load()
      .then((loadedText) => {
        if (controller.signal.aborted) return;
        if (cacheKey) setCachedDocumentText(cacheKey, loadedText);
        setContent(loadedText);
        setLoadingFull(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadingFull(false);
          if (initialText === null) setFailed(true);
        }
      });

    return () => controller.abort();
  }, [cacheKey, doc.documentId, doc.url, initialText, isEmail, needsFetch]);

  const handleCopy = async () => {
    if (!content) return;
    const ok = await copyPlainText(content);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  if (isPdf && doc.url) {
    const showIframe = !ios || forceInlinePdf;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
            >
              {badge.shortLabel}
            </span>
            {doc.attachedLabel ? (
              <span className="truncate text-xs text-[var(--ink-muted)]">
                On {doc.attachedLabel}
              </span>
            ) : null}
          </div>
          <a
            href={doc.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] shrink-0 items-center rounded-xl bg-[var(--tokyo)] px-3.5 text-xs font-bold text-white transition active:scale-95"
          >
            Open PDF ↗
          </a>
        </div>

        {showIframe ? (
          <div className="relative h-[min(78dvh,640px)] w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-input)]">
            {!pdfLoaded ? (
              <div
                aria-busy="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--surface-input)] p-4 text-center"
              >
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--tokyo)]" />
                <p className="text-xs font-medium text-[var(--ink-muted)]">Loading PDF preview…</p>
              </div>
            ) : null}
            <iframe
              src={doc.url}
              title={doc.name}
              onLoad={() => setPdfLoaded(true)}
              className="h-full w-full border-0"
            />
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
            <span
              className={`mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border text-xs font-extrabold tracking-wider ${badge.badgeClass}`}
            >
              PDF
            </span>
            <p className="mt-3 break-words text-sm font-bold text-[var(--ink)]">{doc.name}</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
              Open in your iPhone PDF viewer for full multi-page scrolling and pinch zoom.
            </p>
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white transition active:scale-[0.98]"
            >
              Open PDF in viewer ↗
            </a>
            <button
              type="button"
              onClick={() => setForceInlinePdf(true)}
              className="mt-2 inline-flex min-h-[40px] items-center justify-center text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Try inline preview
            </button>
          </div>
        )}
      </div>
    );
  }

  if (isTextLike) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
            >
              {badge.shortLabel}
            </span>
            {doc.attachedLabel ? (
              <span className="truncate text-xs text-[var(--ink-muted)]">
                On {doc.attachedLabel}
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {content ? (
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition active:scale-95"
              >
                {copied ? "Copied" : "Copy text"}
              </button>
            ) : null}
            {doc.url ? (
              <a
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--osaka)] transition active:scale-95"
              >
                Original ↗
              </a>
            ) : null}
          </div>
        </div>

        {failed ? (
          <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--ink-muted)]">
            Could not load the preview.
          </div>
        ) : content === null ? (
          <div role="status" className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--border)]" />
            <div className="h-3.5 w-full animate-pulse rounded bg-[var(--border)]" />
            <div className="h-3.5 w-5/6 animate-pulse rounded bg-[var(--border)]" />
            <p className="pt-1 text-xs text-[var(--ink-muted)]">Loading preview…</p>
          </div>
        ) : isCsv ? (
          <div className="max-h-[min(68dvh,560px)] overflow-auto rounded-xl border border-[var(--border)] bg-[var(--surface-input)] p-3">
            <pre className="font-mono text-xs leading-relaxed whitespace-pre text-[var(--ink)]">
              {content || "This file is empty."}
            </pre>
          </div>
        ) : (
          <div className="max-h-[min(68dvh,560px)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-[var(--ink)]">
            {content ? <SafeLinkedText text={content} /> : "This document is empty."}
            {loadingFull ? (
              <p className="mt-3 text-xs font-medium text-[var(--ink-muted)]">
                Loading full message…
              </p>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  // Office / other binary file card
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
      <span
        className={`mx-auto inline-flex h-12 min-w-12 items-center justify-center rounded-2xl border px-2.5 text-xs font-extrabold tracking-wider ${badge.badgeClass}`}
      >
        {badge.shortLabel}
      </span>
      <p className="mt-3 break-words text-sm font-bold text-[var(--ink)]">{doc.name}</p>
      <p className="mt-1 text-xs text-[var(--ink-muted)]">
        {[badge.label, doc.attachedLabel ? `On ${doc.attachedLabel}` : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
        Open or download this file to view it in your device app.
      </p>
      {doc.url ? (
        <a
          href={doc.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white transition active:scale-[0.98]"
        >
          Open / Download ↗
        </a>
      ) : null}
    </div>
  );
}

export function DocumentViewer({
  onAddTicket,
  documents,
  initialIndex = 0,
  opener,
  onClose,
}: {
  onAddTicket?: () => void;
  documents: ViewableDocument[];
  initialIndex?: number;
  opener?: HTMLElement | null;
  onClose: () => void;
}) {
  const safeInitial = Math.max(0, Math.min(initialIndex, Math.max(0, documents.length - 1)));
  const [index, setIndex] = useState(safeInitial);

  useEffect(() => {
    setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, documents.length - 1))));
  }, [initialIndex, documents.length]);

  const current = documents[index];
  if (!current) return null;

  const total = documents.length;
  const goPrev = () => setIndex((i) => (i - 1 + total) % total);
  const goNext = () => setIndex((i) => (i + 1) % total);

  if (current.mime.startsWith("image/")) {
    return (
      <ImageLightbox
        onAddTicket={onAddTicket}
        doc={current}
        index={index}
        total={total}
        onPrev={goPrev}
        onNext={goNext}
        opener={opener}
        onClose={onClose}
      />
    );
  }

  if (isPdfDocument(current) && current.url) {
    return (
      <PdfLightbox
        doc={current}
        index={index}
        total={total}
        onPrev={goPrev}
        onNext={goNext}
        opener={opener}
        onClose={onClose}
      />
    );
  }

  const badge = documentBadgeInfo(current);

  return (
    <ModalSheet
      open
      title={current.name}
      subtitle={
        [badge.label, total > 1 ? `${index + 1} of ${total}` : null]
          .filter(Boolean)
          .join(" · ")
      }
      onClose={onClose}
    >
      {total > 1 ? (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
          <button
            type="button"
            onClick={goPrev}
            className="inline-flex min-h-[36px] items-center rounded-lg px-2.5 text-xs font-bold text-[var(--ink)] active:scale-95"
          >
            ← Prev
          </button>
          <span className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
            {index + 1} / {total}
          </span>
          <button
            type="button"
            onClick={goNext}
            className="inline-flex min-h-[36px] items-center rounded-lg px-2.5 text-xs font-bold text-[var(--ink)] active:scale-95"
          >
            Next →
          </button>
        </div>
      ) : null}
      <SheetDocumentBody key={current.id} doc={current} />
    </ModalSheet>
  );
}
