"use client";

import { useMemo, useState } from "react";
import type { TripDocument } from "@/lib/contract";
import { isImageDocument } from "@/lib/documents";
import { apiJson } from "./api";
import { documentBadgeInfo } from "./document-viewer-helpers";
import { DocumentViewer, tripDocToViewable } from "./DocumentViewer";
import { isPdfFile, prepareTripPhoto } from "./photo";

const DOCUMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf";
const PHOTO_ACCEPT = "image/*";

async function uploadOne(file: File): Promise<TripDocument> {
  const prepared = isPdfFile(file) ? file : await prepareTripPhoto(file);
  const form = new FormData();
  form.set("image", prepared, prepared.name);
  const res = await apiJson<{ id: string; name?: string; mime?: string }>("/api/images", {
    method: "POST",
    body: form,
  });
  return {
    id: res.id,
    name: res.name ?? prepared.name,
    mime: res.mime ?? prepared.type ?? "image/jpeg",
  };
}

export function DocumentThumbs({
  documents,
  compact = false,
}: {
  documents: TripDocument[];
  compact?: boolean;
}) {
  const [viewer, setViewer] = useState<{ index: number; opener: HTMLElement | null } | null>(null);
  const viewable = useMemo(() => documents.map(tripDocToViewable), [documents]);

  if (documents.length === 0) return null;

  return (
    <>
      <div className={`flex flex-wrap items-center gap-2 ${compact ? "mt-1.5" : "mt-2.5"}`}>
        {documents.map((doc, index) => {
          if (isImageDocument(doc)) {
            return (
              <button
                key={doc.id}
                type="button"
                aria-label={`Preview ${doc.name}`}
                aria-haspopup="dialog"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewer({ index, opener: e.currentTarget });
                }}
                className="group relative h-16 w-[88px] shrink-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] transition hover:border-[var(--border-strong)] active:scale-95"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/images/${encodeURIComponent(doc.id)}`}
                  alt={doc.name}
                  width={88}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            );
          }

          const badge = documentBadgeInfo(doc);
          return (
            <button
              key={doc.id}
              type="button"
              aria-label={`Preview ${doc.name}`}
              aria-haspopup="dialog"
              onClick={(e) => {
                e.stopPropagation();
                setViewer({ index, opener: e.currentTarget });
              }}
              className="inline-flex min-h-[40px] max-w-[220px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-left transition hover:border-[var(--border-strong)] active:scale-95"
            >
              <span
                className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
              >
                {badge.shortLabel}
              </span>
              <span className="min-w-0 truncate text-xs font-semibold text-[var(--ink)]">
                {doc.name}
              </span>
            </button>
          );
        })}
      </div>
      {viewer !== null ? (
        <DocumentViewer
          documents={viewable}
          initialIndex={viewer.index}
          opener={viewer.opener}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </>
  );
}

export function DocumentAttach({
  documents,
  onChange,
  onError,
  linkFieldId,
}: {
  documents: TripDocument[];
  onChange: (documents: TripDocument[]) => void;
  onError: (message: string) => void;
  linkFieldId?: string;
}) {
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [viewer, setViewer] = useState<{ index: number; opener: HTMLElement | null } | null>(null);
  const viewable = useMemo(() => documents.map(tripDocToViewable), [documents]);
  const busy = uploadProgress !== null;

  const addFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    setUploadProgress({ done: 0, total: files.length });
    const uploaded: TripDocument[] = [];
    const failed: string[] = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i]!;
      try {
        uploaded.push(await uploadOne(file));
      } catch (error) {
        failed.push(error instanceof Error ? error.message : `Could not save ${file.name}.`);
      }
      setUploadProgress({ done: i + 1, total: files.length });
    }
    if (uploaded.length > 0) onChange([...documents, ...uploaded]);
    if (failed.length > 0) onError(failed[0] ?? "Could not save that file.");
    setUploadProgress(null);
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          Files & Photos
        </p>
        {uploadProgress ? (
          <span className="text-xs font-semibold tabular-nums text-[var(--osaka)]">
            Uploading {Math.min(uploadProgress.done + 1, uploadProgress.total)}/{uploadProgress.total}…
          </span>
        ) : documents.length > 0 ? (
          <span className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
            {documents.length} attached
          </span>
        ) : null}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <label
          className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98] ${
            !linkFieldId ? "col-span-2" : ""
          } ${busy ? "opacity-60" : ""}`}
        >
          <span>{busy ? "Uploading…" : "Add files"}</span>
          <input
            type="file"
            accept={DOCUMENT_ACCEPT}
            multiple
            disabled={busy}
            aria-label="Import Document"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              const files = e.target.files;
              void addFiles(files);
              e.target.value = "";
            }}
          />
        </label>
        <label
          className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98] ${
            busy ? "opacity-60" : ""
          }`}
        >
          <span>Photos</span>
          <input
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            disabled={busy}
            aria-label="Choose Photo from Library"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              const files = e.target.files;
              void addFiles(files);
              e.target.value = "";
            }}
          />
        </label>
        <label
          className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98] ${
            busy ? "opacity-60" : ""
          }`}
        >
          <span>Camera</span>
          <input
            type="file"
            accept={PHOTO_ACCEPT}
            capture="environment"
            disabled={busy}
            aria-label="Take a Photo"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              const files = e.target.files;
              void addFiles(files);
              e.target.value = "";
            }}
          />
        </label>
        {linkFieldId ? (
          <button
            type="button"
            onClick={() => document.getElementById(linkFieldId)?.focus()}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98]"
          >
            <span>Save Link</span>
          </button>
        ) : null}
      </div>

      {documents.length > 0 ? (
        <ul className="mt-2.5 space-y-1.5">
          {documents.map((doc, index) => {
            const isImg = isImageDocument(doc);
            const badge = documentBadgeInfo(doc);
            return (
              <li
                key={doc.id}
                className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5"
              >
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={(e) => setViewer({ index, opener: e.currentTarget })}
                  className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  {isImg ? (
                    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/images/${encodeURIComponent(doc.id)}`}
                        alt={doc.name}
                        width={48}
                        height={48}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    </span>
                  ) : (
                    <span
                      className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
                    >
                      {badge.shortLabel}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--ink)]">
                      {doc.name}
                    </span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {badge.label} · Tap to preview
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${doc.name}`}
                  onClick={() => onChange(documents.filter((row) => row.id !== doc.id))}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-base font-bold text-[var(--danger)] transition hover:bg-[var(--danger-bg)] active:scale-95"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {viewer !== null ? (
        <DocumentViewer
          documents={viewable}
          initialIndex={viewer.index}
          opener={viewer.opener}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </div>
  );
}

export function firstImageId(documents: TripDocument[]): string | null {
  return documents.find((doc) => isImageDocument(doc))?.id ?? null;
}
