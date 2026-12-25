"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { documentTypeLabel } from "@/lib/documents";
import { apiJson } from "./api";
import { KabukiYoooPeek } from "./icons/JapanUIElements";
import { isKeptDocumentFile, prepareTripPhoto } from "./photo";
import { currentAppPath, profileHref } from "./profile-return";
import { ModalSheet } from "./StationBadge";
import { FolderIcon, PlusIcon, SectionLabel } from "./TripIcons";
import { useTrip } from "./TripProvider";

const DOCUMENT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.pdf,.docx,.doc,.rtf,.odt,.xlsx,.csv,.eml,.txt,text/plain,text/csv,message/rfc822,application/msword,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.text";

function keptDocuments(documents: TripFolderDocument[]): TripFolderDocument[] {
  return documents.filter((doc) => doc.status === "kept" || doc.status === "placed");
}

export function DocumentsFolder({
  documents,
  onReview,
}: {
  documents: TripFolderDocument[];
  onReview: () => void;
}) {
  const { requireMember, bootstrap, showToast } = useTrip();
  const [addOpen, setAddOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const entriesId = useId();
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const unmatched = bootstrap?.unmatchedMail.length ?? 0;

  return (
    <section className="relative mt-14 rounded-2xl border border-white/[0.09] bg-[#1C1C1E] px-3 py-2">
      <KabukiYoooPeek onClick={() => showToast("ヨォォォ! Safe travels!")} />
      <div className="flex items-center gap-2 [--ink:#fff] [--ink-muted:#b9b9c0]">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={entriesId}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2"
        >
          <SectionLabel icon={<FolderIcon />}>Documents</SectionLabel>
          <span className="ml-auto text-xs font-semibold text-[var(--ink-muted)]">
            {unmatched > 0
              ? `${unmatched} unmatched`
              : waiting.length > 0
                ? `${waiting.length} waiting`
                : kept.length === 0
                  ? "None yet"
                  : `${kept.length} ${kept.length === 1 ? "file" : "files"}`}
          </span>
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform ${expanded ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {waiting.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              onReview();
            }}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#64B5FF]"
          >
            Review
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Add documents"
          onClick={() => {
            if (!requireMember()) return;
            setAddOpen(true);
          }}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--tokyo)]"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      </div>
      <div id={entriesId} hidden={!expanded}>
        {expanded ? <DocumentEntries documents={documents} /> : null}
      </div>
      <AddDocumentsSheet
        open={addOpen}
        documents={documents}
        onClose={() => setAddOpen(false)}
        onReview={() => {
          setAddOpen(false);
          onReview();
        }}
      />
    </section>
  );
}

function DocumentEntries({ documents }: { documents: TripFolderDocument[] }) {
  const { requireMember, refresh } = useTrip();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const rows = [...waiting, ...kept];
  const preview = rows.find((doc) => doc.id === previewId);

  const remove = async (id: string) => {
    if (!requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      await apiJson(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove that document.");
    } finally {
      setBusy(false);
    }
  };

  if (rows.length === 0) return null;

  return (
    <>
      <div className="mt-1 border-t border-white/[0.06] pt-1 [--ink:#fff] [--ink-muted:#b9b9c0] [--danger:#ff7875]">
        {err ? <p className="mb-2 text-sm text-[var(--danger)]">{err}</p> : null}
        <ul>
          {rows.map((doc) => (
            <li key={doc.id} className="flex items-center gap-3 py-1">
              <span className="w-12 shrink-0 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                {documentTypeLabel(doc)}
              </span>
              <button
                type="button"
                onClick={() => setPreviewId(doc.id)}
                aria-haspopup="dialog"
                className="min-h-[44px] min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-sm font-semibold text-[var(--ink)]">{doc.name}</span>
                {doc.status === "waiting" || doc.attachedLabel ? (
                  <span className="block truncate text-xs text-[var(--ink-muted)]">
                    {doc.status === "waiting" ? "Waiting for review" : `On ${doc.attachedLabel}`}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove(doc.id)}
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--danger)] disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
      {preview ? <DocumentPreview key={preview.id} document={preview} onClose={() => setPreviewId(null)} /> : null}
    </>
  );
}

function DocumentPreview({ document, onClose }: { document: TripFolderDocument; onClose: () => void }) {
  const { id, kind, mime, name, imageId } = document;
  const fileUrl = imageId ? `/api/images/${encodeURIComponent(imageId)}` : null;
  const [content, setContent] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const textPreview = kind === "email" || mime === "text/csv" || mime === "text/plain";

  useEffect(() => {
    if (!textPreview) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const load = async () => {
      if (kind === "email") {
        const { document } = await apiJson<{ document: TripFolderDocument }>(`/api/documents/${encodeURIComponent(id)}`, options);
        return document.body;
      }
      if (!fileUrl) throw new Error("File unavailable");
      const response = await fetch(fileUrl, options);
      if (!response.ok) throw new Error("File unavailable");
      return (await response.text()).slice(0, 200_000);
    };
    void load().then(setContent).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [fileUrl, id, kind, textPreview]);

  return (
    <ModalSheet open title={name} subtitle={documentTypeLabel(document)} onClose={onClose}>
      {failed ? (
        <p role="status" className="text-sm text-[var(--ink-muted)]">Could not load the preview.</p>
      ) : textPreview ? (
        content === null ? (
          <p role="status" className="text-sm text-[var(--ink-muted)]">Loading preview…</p>
        ) : (
          <p className="max-h-[55dvh] overflow-auto whitespace-pre-wrap break-words text-sm text-[var(--ink)]">
            {content || "This document is empty."}
          </p>
        )
      ) : fileUrl && mime.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl} alt={name} onError={() => setFailed(true)} className="mx-auto max-h-[55dvh] max-w-full object-contain" />
      ) : fileUrl && mime === "application/pdf" ? (
        <iframe src={fileUrl} title={name} className="h-[55dvh] w-full rounded-lg border border-[var(--border)]" />
      ) : (
        <p className="text-sm text-[var(--ink-muted)]">Preview unavailable for this file type.</p>
      )}
      {fileUrl ? (
        <a
          href={fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
        >
          Open original
        </a>
      ) : null}
    </ModalSheet>
  );
}

function AddDocumentsSheet({
  open,
  documents,
  onClose,
  onReview,
}: {
  open: boolean;
  documents: TripFolderDocument[];
  onClose: () => void;
  onReview: () => void;
}) {
  const { requireMember, refresh, showToast } = useTrip();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [emailText, setEmailText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = documents.filter((doc) => doc.status === "waiting");

  if (!open) return null;

  const afterSave = async (saved: TripFolderDocument[]) => {
    await refresh();
    if (saved.some((doc) => doc.status === "waiting")) onReview();
    else onClose();
  };

  const addFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0 || !requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      for (const file of files) {
        const prepared = isKeptDocumentFile(file) ? file : await prepareTripPhoto(file);
        form.append("file", prepared, prepared.name);
      }
      const res = await apiJson<{ documents?: TripFolderDocument[]; document: TripFolderDocument }>("/api/documents", {
        method: "POST",
        body: form,
      });
      await afterSave(res.documents ?? [res.document]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save that file.");
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async (text: string, name?: string) => {
    if (!requireMember()) return;
    if (!text.trim()) {
      setErr("Paste the email text.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiJson<{ document: TripFolderDocument }>("/api/documents", {
        method: "POST",
        body: JSON.stringify({ text, name }),
      });
      setEmailText("");
      await afterSave([res.document]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save that email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open
      title="Add documents"
      subtitle="Add a photo, PDF, Word file, or email. Clear matches attach to the trip. Anything else waits for review. Files stay in Documents."
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm text-[var(--ink)]">
              You can forward emails to <span className="font-semibold">bookings@nipponhq.app</span> and we&apos;ll read them in and add them to your itinerary.
            </p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText("bookings@nipponhq.app")
                  .then(() => showToast("Forwarding address copied"))
                  .catch(() => setErr("Could not copy address."));
              }}
              className="min-h-[36px] shrink-0 rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--ink)]"
            >
              Copy
            </button>
          </div>
          <a href={profileHref(currentAppPath(pathname, searchParams.toString()))} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]">
            Add your forwarding addresses here
          </a>
        </div>
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]">
          {busy ? "Saving..." : "Add files"}
          <input
            type="file"
            accept={DOCUMENT_ACCEPT}
            multiple
            disabled={busy}
            aria-label="Add files"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]">
          Choose Photo from Library
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy}
            aria-label="Choose Photo from Library"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]">
          Take a Photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            aria-label="Take a Photo"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <textarea
          value={emailText}
          onChange={(e) => setEmailText(e.target.value)}
          rows={4}
          placeholder="Paste a booking email"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void saveEmail(emailText)}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
        >
          Save
        </button>
        {waiting.length > 0 ? (
          <button
            type="button"
            disabled={busy}
            onClick={onReview}
            className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
          >
            Review waiting documents
          </button>
        ) : null}
        {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
      </div>
    </ModalSheet>
  );
}
