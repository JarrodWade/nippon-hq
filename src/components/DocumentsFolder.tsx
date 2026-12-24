"use client";

import { useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { DOCUMENT_CATEGORIES, documentCategoryLabel, type DocumentCategory } from "@/lib/document-category";
import { isImageDocument } from "@/lib/documents";
import { apiJson } from "./api";
import { isPdfFile, prepareTripPhoto } from "./photo";
import { ModalSheet } from "./StationBadge";
import { BedIcon, FolderIcon, PinIcon, PlaneIcon, SectionLabel } from "./TripIcons";
import { useTrip } from "./TripProvider";

const DOCUMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf,.eml,.txt,text/plain,message/rfc822";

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
  const { requireMember, refresh, bootstrap } = useTrip();
  const [open, setOpen] = useState(false);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const unmatched = bootstrap?.unmatchedMail.length ?? 0;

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
            {unmatched > 0
              ? `${unmatched} unmatched`
              : waiting.length > 0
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
  const { requireMember, refresh, bootstrap } = useTrip();
  const [emailText, setEmailText] = useState("");
  const [forwardAddress, setForwardAddress] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const configuredAddress = bootstrap?.forwardingAddress ?? null;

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
      subtitle="PDFs, photos, and saved emails for this trip. Hotel files sit under Stay, flights under Flight, and bookings under Activity."
      onClose={onClose}
    >
      <div className="space-y-3">
        {configuredAddress ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Forward bookings to</p>
            <p className="mt-1 break-all text-sm font-semibold text-[var(--ink)]">{configuredAddress}</p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(configuredAddress).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                });
              }}
              className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
            >
              {copied ? "Copied" : "Copy address"}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-[var(--ink-muted)]">
              After the shared forwarding address is set up, paste it here so members can copy it.
            </p>
            <input
              value={forwardAddress}
              onChange={(e) => setForwardAddress(e.target.value)}
              placeholder="bookings@your-receiving-domain"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!requireMember()) return;
                if (!forwardAddress.trim()) {
                  setErr("Paste the forwarding address.");
                  return;
                }
                setBusy(true);
                setErr(null);
                void apiJson("/api/inbound", {
                  method: "POST",
                  body: JSON.stringify({ forwardingAddress: forwardAddress }),
                })
                  .then(() => refresh())
                  .catch((error: unknown) => {
                    setErr(error instanceof Error ? error.message : "Could not save that address.");
                  })
                  .finally(() => setBusy(false));
              }}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
            >
              Save forwarding address
            </button>
          </div>
        )}
        <div className="space-y-2">
          <p className="text-sm text-[var(--ink-muted)]">
            Save the email you forward from. If you belong to exactly one trip, the next forward from that address lands there as waiting.
          </p>
          <input
            value={memberEmail || bootstrap?.memberEmail || ""}
            onChange={(e) => setMemberEmail(e.target.value)}
            placeholder="Email you forward from"
            inputMode="email"
            autoComplete="email"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!requireMember()) return;
              setBusy(true);
              setErr(null);
              void apiJson("/api/inbound", {
                method: "POST",
                body: JSON.stringify({ memberEmail: memberEmail || bootstrap?.memberEmail || "" }),
              })
                .then(() => refresh())
                .catch((error: unknown) => {
                  setErr(error instanceof Error ? error.message : "Could not save that email.");
                })
                .finally(() => setBusy(false));
            }}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
          >
            Save forwarding email
          </button>
        </div>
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
        {DOCUMENT_CATEGORIES.map((category) => (
          <DocumentList
            key={category}
            title={documentCategoryLabel(category)}
            category={category}
            documents={kept.filter((doc) => doc.category === category)}
            onRemove={remove}
          />
        ))}
        <DocumentList title="Other" documents={kept.filter((doc) => !doc.category)} onRemove={remove} />
        {waiting.length === 0 && kept.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">No documents yet. Add a PDF, photo, or email.</p>
        ) : null}
      </div>
    </ModalSheet>
  );
}

function CategoryIcon({ category }: { category?: DocumentCategory }) {
  if (category === "stay") return <BedIcon className="h-3.5 w-3.5" />;
  if (category === "flight") return <PlaneIcon className="h-3.5 w-3.5" />;
  if (category === "activity") return <PinIcon className="h-3.5 w-3.5" />;
  return null;
}

function DocumentList({
  title,
  documents,
  onRemove,
  category,
}: {
  title: string;
  documents: TripFolderDocument[];
  onRemove: (id: string) => Promise<void>;
  category?: DocumentCategory;
}) {
  if (documents.length === 0) return null;
  return (
    <div>
      <p className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
        <CategoryIcon category={category} />
        {title}
      </p>
      <ul className="mt-2 space-y-2">
        {documents.map((doc) => (
          <li key={doc.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
            {doc.category ? (
              <p className="mb-1 text-xs font-semibold text-[var(--ink-muted)]">{documentCategoryLabel(doc.category)}</p>
            ) : null}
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
