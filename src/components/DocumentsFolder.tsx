"use client";

import { useRef, useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { documentTypeLabel } from "@/lib/documents";
import { apiJson } from "./api";
import { KabukiYoooPeek } from "./icons/JapanUIElements";
import { isPdfFile, prepareTripPhoto } from "./photo";
import { ModalSheet } from "./StationBadge";
import { FolderIcon, PlusIcon, SectionLabel } from "./TripIcons";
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
  const { requireMember, bootstrap, showToast } = useTrip();
  const [addOpen, setAddOpen] = useState(false);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const unmatched = bootstrap?.unmatchedMail.length ?? 0;

  return (
    <section className="relative mt-14 rounded-2xl border border-white/[0.09] bg-[#1C1C1E] px-3 py-2">
      <KabukiYoooPeek onClick={() => showToast("ヨォォォ! Safe travels!")} />
      <div className="flex items-center gap-2 [--ink:#fff] [--ink-muted:#b9b9c0]">
        <div className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2">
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
        </div>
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
      <DocumentEntries documents={documents} />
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
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const kept = keptDocuments(documents);
  const rows = [...waiting, ...kept];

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
    <div className="mt-1 border-t border-white/[0.06] pt-1 [--ink:#fff] [--ink-muted:#b9b9c0] [--danger:#ff7875]">
      {err ? <p className="mb-2 text-sm text-[var(--danger)]">{err}</p> : null}
      <ul>
        {rows.map((doc) => (
          <li key={doc.id} className="flex items-center gap-3 py-1">
            <span className="w-12 shrink-0 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {documentTypeLabel(doc)}
            </span>
            <span className="min-w-0 flex-1">
              {doc.imageId ? (
                <a
                  href={`/api/images/${encodeURIComponent(doc.imageId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate text-sm font-semibold text-[var(--ink)]"
                >
                  {doc.name}
                </a>
              ) : (
                <span className="block truncate text-sm font-semibold text-[var(--ink)]">{doc.name}</span>
              )}
              {doc.status === "waiting" || doc.attachedLabel ? (
                <span className="block truncate text-xs text-[var(--ink-muted)]">
                  {doc.status === "waiting" ? "Waiting for review" : `On ${doc.attachedLabel}`}
                </span>
              ) : null}
            </span>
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
  const { requireMember, refresh, bootstrap } = useTrip();
  const exportRef = useRef<HTMLInputElement>(null);
  const [emailText, setEmailText] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const configuredAddress = bootstrap?.forwardingAddress ?? null;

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
        const prepared = isPdfFile(file) || /\.(eml|txt)$/i.test(file.name) ? file : await prepareTripPhoto(file);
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

  const attachExport = async (next: File | null) => {
    if (!next) return;
    const name = next.name.toLowerCase();
    const zip = name.endsWith(".zip") || next.type === "application/zip" || next.type === "application/x-zip-compressed";
    if (zip) {
      setErr("iPhone WhatsApp exports are zip files. Add the chat as a file, or paste the messages.");
      return;
    }
    try {
      await saveEmail(await next.text(), next.name);
    } catch {
      setErr("Could not read that WhatsApp export.");
    }
  };

  return (
    <ModalSheet
      open
      title="Add documents"
      subtitle="Add a screenshot, PDF, or email. Clear matches attach to the trip. Anything else waits for review. Files stay in Documents."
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
        ) : null}
        <div className="space-y-2">
          <p className="text-sm text-[var(--ink-muted)]">
            Save the email you forward from. Confirm it from the message we send. After that, if you belong to exactly one trip, the next forward from that address lands there as waiting. Until then, members of the trip can still assign waiting mail by hand.
          </p>
          {bootstrap?.memberEmail && !bootstrap.memberEmailVerified ? (
            <p className="text-sm text-[var(--ink-muted)]">Check that inbox for the confirmation link.</p>
          ) : null}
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
        <input
          ref={exportRef}
          type="file"
          accept=".txt,.zip,text/plain,application/zip,application/x-zip-compressed"
          className="hidden"
          onChange={(e) => {
            void attachExport(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => exportRef.current?.click()}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
        >
          Add a WhatsApp export
        </button>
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
          Save email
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
