"use client";

import { useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { isImageDocument } from "@/lib/documents";
import { apiJson } from "./api";
import { isPdfFile, prepareTripPhoto } from "./photo";
import { ModalSheet } from "./StationBadge";
import { FolderIcon, SectionLabel } from "./TripIcons";
import { useTrip } from "./TripProvider";

const DOCUMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf,.eml,.txt,text/plain,message/rfc822";

export function DocumentsFolder({
  documents,
  onReview,
}: {
  documents: TripFolderDocument[];
  onReview: () => void;
}) {
  const { requireMember, refresh } = useTrip();
  const [open, setOpen] = useState(false);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = documents.filter((doc) => doc.status === "kept");

  return (
    <section className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <SectionLabel icon={<FolderIcon />}>Documents</SectionLabel>
          <span className="text-xs font-semibold text-[var(--ink-muted)]">
            {waiting.length > 0
              ? `${waiting.length} waiting`
              : kept.length === 0
                ? "None yet"
                : `${kept.length} ${kept.length === 1 ? "file" : "files"}`}
          </span>
        </button>
        {waiting.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              onReview();
            }}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
          >
            Review
          </button>
        ) : null}
      </div>
      <DocumentsSheet open={open} documents={documents} onClose={() => setOpen(false)} onReview={onReview} />
    </section>
  );
}

function DocumentsSheet({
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
  const { requireMember, refresh } = useTrip();
  const [emailText, setEmailText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = documents.filter((doc) => doc.status === "kept");

  if (!open) return null;

  const addFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0 || !requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      for (const file of files) {
        const prepared = isPdfFile(file) || /\.(eml|txt)$/i.test(file.name) ? file : await prepareTripPhoto(file);
        form.append("file", prepared, prepared.name);
      }
      await apiJson("/api/documents", { method: "POST", body: form });
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save that file.");
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async () => {
    if (!requireMember()) return;
    if (!emailText.trim()) {
      setErr("Paste the email text.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await apiJson("/api/documents", {
        method: "POST",
        body: JSON.stringify({ text: emailText }),
      });
      setEmailText("");
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save that email.");
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <ModalSheet
      open
      title="Documents"
      subtitle="PDFs, photos, and saved emails for this trip. Review places a booking, or leave the file here."
      onClose={onClose}
    >
      <div className="space-y-3">
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]">
          {busy ? "Saving..." : "Import Document"}
          <input
            type="file"
            accept={DOCUMENT_ACCEPT}
            multiple
            disabled={busy}
            aria-label="Import Document"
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
          onClick={() => void saveEmail()}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
        >
          Save email
        </button>
        {waiting.length > 0 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onClose();
              onReview();
            }}
            className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
          >
            Review waiting documents
          </button>
        ) : null}
        {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
        <DocumentList title="Waiting for review" documents={waiting} onRemove={remove} />
        <DocumentList title="In Documents" documents={kept} onRemove={remove} />
        {waiting.length === 0 && kept.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">No documents yet. Add a PDF, photo, or email.</p>
        ) : null}
      </div>
    </ModalSheet>
  );
}

function DocumentList({
  title,
  documents,
  onRemove,
}: {
  title: string;
  documents: TripFolderDocument[];
  onRemove: (id: string) => Promise<void>;
}) {
  if (documents.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">{title}</p>
      <ul className="mt-2 space-y-2">
        {documents.map((doc) => (
          <li key={doc.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
            {doc.imageId && isImageDocument({ id: doc.imageId, name: doc.name, mime: doc.mime }) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/images/${encodeURIComponent(doc.imageId)}`}
                alt={doc.name}
                className="max-h-32 max-w-full rounded-xl object-contain"
              />
            ) : doc.imageId ? (
              <a
                href={`/api/images/${encodeURIComponent(doc.imageId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-sm font-semibold text-[var(--osaka)]"
              >
                {doc.name}
              </a>
            ) : (
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">{doc.name}</p>
                <p className="mt-1 line-clamp-4 text-xs text-[var(--ink-muted)]">{doc.body}</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => void onRemove(doc.id)}
              className="mt-1 flex min-h-[44px] items-center text-xs font-semibold text-[var(--danger)]"
            >
              Remove Document
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
