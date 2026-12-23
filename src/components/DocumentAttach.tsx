"use client";

import { useRef, useState } from "react";
import type { TripDocument } from "@/lib/contract";
import { isImageDocument } from "@/lib/documents";
import { apiJson } from "./api";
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
  if (documents.length === 0) return null;
  return (
    <span className={`flex flex-wrap gap-2 ${compact ? "" : "mt-2"}`}>
      {documents.map((doc) =>
        isImageDocument(doc) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={doc.id}
            src={`/api/images/${encodeURIComponent(doc.id)}`}
            alt={doc.name}
            className="max-h-40 max-w-full rounded-xl object-contain"
          />
        ) : (
          <a
            key={doc.id}
            href={`/api/images/${encodeURIComponent(doc.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--osaka)]"
          >
            {doc.name}
          </a>
        ),
      )}
    </span>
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
  const documentRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const addFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    setBusy(true);
    const uploaded: TripDocument[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        uploaded.push(await uploadOne(file));
      } catch (error) {
        failed.push(error instanceof Error ? error.message : `Could not save ${file.name}.`);
      }
    }
    if (uploaded.length > 0) onChange([...documents, ...uploaded]);
    if (failed.length > 0) onError(failed[0] ?? "Could not save that file.");
    setBusy(false);
  };

  return (
    <div>
      <p className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Add File, Photo or Link</p>
      <p className="mt-1 text-xs text-[var(--ink-muted)]">
        Import Document, Choose Photo from Library, or Take a Photo. Select several photos or documents at once.
      </p>
      <div className="mt-1.5 grid gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => documentRef.current?.click()}
          className="flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          {busy ? "Uploading..." : "Import Document"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => libraryRef.current?.click()}
          className="flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          Choose Photo from Library
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => cameraRef.current?.click()}
          className="flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          Take a Photo
        </button>
        {linkFieldId ? (
          <button
            type="button"
            onClick={() => document.getElementById(linkFieldId)?.focus()}
            className="flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)]"
          >
            Save Link
          </button>
        ) : null}
      </div>
      <input
        ref={documentRef}
        type="file"
        accept={DOCUMENT_ACCEPT}
        multiple
        className="sr-only"
        aria-label="Import Document"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={libraryRef}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        className="sr-only"
        aria-label="Choose Photo from Library"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept={PHOTO_ACCEPT}
        capture="environment"
        className="sr-only"
        aria-label="Take a Photo"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {documents.length > 0 ? (
        <ul className="mt-2 space-y-2">
          {documents.map((doc) => (
            <li key={doc.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              {isImageDocument(doc) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/images/${encodeURIComponent(doc.id)}`}
                  alt={doc.name}
                  className="max-h-32 max-w-full rounded-xl object-contain"
                />
              ) : (
                <a
                  href={`/api/images/${encodeURIComponent(doc.id)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-[var(--osaka)]"
                >
                  {doc.name}
                </a>
              )}
              <button
                type="button"
                onClick={() => onChange(documents.filter((row) => row.id !== doc.id))}
                className="mt-1 inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--danger)]"
              >
                Remove Document
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function firstImageId(documents: TripDocument[]): string | null {
  return documents.find((doc) => isImageDocument(doc))?.id ?? null;
}
