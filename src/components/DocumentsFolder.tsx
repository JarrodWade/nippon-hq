"use client";

import { RenderObservation } from "./RenderObservation";
import { usePathname, useSearchParams } from "next/navigation";
import { useId, useMemo, useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { apiJson } from "./api";
import { ImportProgress, interruptedRead, processingDocument } from "./ImportProgress";
import { sectionSummary, unfinished } from "./import-draft";
import { documentBadgeInfo } from "./document-viewer-helpers";
import { DocumentViewer, folderDocToViewable } from "./DocumentViewer";
import { KabukiYoooPeek } from "./icons/JapanUIElements";
import { LazyThumb } from "./LazyThumb";
import { isKeptDocumentFile, prepareTripPhoto } from "./photo";
import { currentAppPath, profileHref } from "./profile-return";
import { ModalSheet } from "./StationBadge";
import { FolderIcon, PlusIcon, SectionLabel } from "./TripIcons";
import { useTrip } from "./TripProvider";

const DOCUMENT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.pdf,.docx,.rtf,.odt,.xlsx,.csv,.eml,.txt,text/plain,text/csv,message/rfc822,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.text";

function keptDocuments(documents: TripFolderDocument[]): TripFolderDocument[] {
  return documents.filter((doc) => doc.status === "kept" || doc.status === "placed");
}

function waitingSummaryLabel(waiting: TripFolderDocument[]): string {
  const ready = waiting.filter((doc) => doc.extractionStatus === "ready").length;
  const attention = waiting.filter(
    (doc) => doc.extractionStatus === "needs_attention" || doc.extractionStatus === "failed",
  ).length;

  if (ready > 0 && attention > 0) {
    return `${ready} ready · ${attention} attention`;
  }
  if (ready > 0) {
    return `${ready} ready to review`;
  }
  if (attention > 0) {
    return `${attention} ${attention === 1 ? "needs" : "need"} attention`;
  }
  return `${waiting.length} waiting`;
}

function rowSubtitle(doc: TripFolderDocument, fallbackLabel: string): string {
  if (doc.status === "waiting") {
    const status = doc.extractionStatus ?? "idle";
    if (doc.sectionProgress?.total) return sectionSummary(doc.sectionProgress);
    if (status === "reading") return "Reading…";
    if (status === "queued" || status === "idle") return "Queued to read";
    if (status === "ready") return "Ready to review";
    if (status === "needs_attention") return "Needs attention";
    if (status === "failed") return doc.extractionError || "Failed to read";
    return "Waiting for review";
  }
  return doc.attachedLabel ? `On ${doc.attachedLabel}` : fallbackLabel;
}

export function DocumentsFolder({
  documents,
  tripId,
  onReview,
  onOpenPendingMail,
  compact = false,
}: {
  compact?: boolean;
  documents: TripFolderDocument[];
  tripId?: string;
  onReview: () => void;
  onOpenPendingMail?: () => void;
}) {
  const { requireMember, bootstrap, showToast } = useTrip();
  const [addOpen, setAddOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const entriesId = useId();
  const waiting = documents.filter((doc) => doc.status === "waiting");
  const reading = waiting.filter(processingDocument);
  const kept = keptDocuments(documents);
  const pendingMail = bootstrap?.pendingMail ?? [];
  const matchingPendingCount = tripId
    ? pendingMail.filter((mail) => mail.suggestedTripId === tripId).length
    : 0;

  return (
    <section className={`relative ${compact ? "[&>button]:right-2" : "mt-14 py-2"} rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3`}>
      <KabukiYoooPeek onClick={() => showToast("ヨォォォ! Safe travels!")} />

      {pendingMail.length > 0 && onOpenPendingMail ? (
        <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-[var(--tokyo)]/30 bg-[var(--tokyo)]/10 px-3 py-2">
          <p className="min-w-0 text-xs font-semibold text-[var(--ink)]">
            {matchingPendingCount > 0
              ? `${matchingPendingCount} forwarded ${matchingPendingCount === 1 ? "email matches" : "emails match"} this trip`
              : `${pendingMail.length} forwarded ${pendingMail.length === 1 ? "email" : "emails"} waiting for approval`}
          </p>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              onOpenPendingMail();
            }}
            className="min-h-[34px] shrink-0 rounded-lg bg-[var(--tokyo)] px-3 text-xs font-bold text-white"
          >
            Review
          </button>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={entriesId}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2"
        >
          <SectionLabel icon={<FolderIcon />}>Documents</SectionLabel>
          <span className="ml-auto text-xs font-semibold text-[var(--ink-muted)]">
            {reading.length > 0 ? null : waiting.length > 0
              ? waitingSummaryLabel(waiting)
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
      {reading.length > 0 && <div className="pb-3">
        <ImportProgress done={waiting.length - reading.length} total={waiting.length}
          stopped={reading.every(doc => interruptedRead(doc, Date.now()))} />
      </div>}
      <div id={entriesId} hidden={!expanded}>
        {expanded ? <DocumentEntries documents={documents} onReview={onReview} /> : null}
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

function DocumentEntries({
  documents,
  onReview,
}: {
  documents: TripFolderDocument[];
  onReview: () => void;
}) {
  const { requireMember, refresh, showToast } = useTrip();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rereadId, setRereadId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ index: number; opener: HTMLElement | null } | null>(null);
  const rows = useMemo(() => {
    const waiting = documents.filter((doc) => doc.status === "waiting");
    const kept = keptDocuments(documents);
    return [...waiting, ...kept];
  }, [documents]);
  const viewable = useMemo(() => rows.map(folderDocToViewable), [rows]);

  const remove = async (id: string) => {
    if (!requireMember()) return;
    setBusyId(id);
    setErr(null);
    try {
      await apiJson(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
      setConfirmRemoveId(null);
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove that document.");
    } finally {
      setBusyId(null);
    }
  };

  const reread = async (doc: TripFolderDocument) => {
    if (!requireMember()) return;
    setRereadId(doc.id);
    setErr(null);
    try {
      await apiJson(`/api/documents/${encodeURIComponent(doc.id)}/extract`, {
        method: "POST",
        body: JSON.stringify({ background: true }),
      });
      await refresh();
      showToast(`Re-reading "${doc.name}"…`);
      onReview();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not re-read that document.");
    } finally {
      setRereadId(null);
    }
  };

  if (rows.length === 0) return null;

  return (
    <>
      <div className="mt-1 border-t border-[var(--border)] pt-1.5">
        {err ? <p className="mb-2 text-sm text-[var(--danger)]">{err}</p> : null}
        <ul className="divide-y divide-[var(--border)]">
          {rows.map((doc, index) => {
            const isPhoto = doc.mime.startsWith("image/") && Boolean(doc.imageId);
            const badge = documentBadgeInfo(doc);
            const confirming = confirmRemoveId === doc.id;
            const deleting = busyId === doc.id;
            const rereading = rereadId === doc.id;
            const canReread =
              doc.status !== "waiting" ||
              doc.extractionStatus === "failed" ||
              doc.extractionStatus === "needs_attention";
            return (
              <li key={doc.id} className="flex items-center gap-2 py-1.5">
                <RenderObservation surface="folder" id={doc.id} kind={doc.category} />
                <button
                  type="button"
                  onClick={(e) => {
                    setConfirmRemoveId(null);
                    setViewer({ index, opener: e.currentTarget });
                  }}
                  aria-haspopup="dialog"
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  {isPhoto && doc.imageId ? (
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)]">
                      <LazyThumb
                        src={`/api/images/${encodeURIComponent(doc.imageId)}`}
                        alt=""
                        width={36}
                        height={36}
                      />
                    </span>
                  ) : (
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
                    >
                      {badge.shortLabel}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-[var(--ink)]">{doc.name}</span>
                      {doc.isDuplicate ? (
                        <span className="shrink-0 rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--amber-ink)]">
                          Duplicate
                        </span>
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-[var(--ink-muted)]">
                      {rowSubtitle(doc, badge.label)}
                    </span>
                  </span>
                </button>

                {confirming ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void remove(doc.id)}
                      className="inline-flex min-h-[36px] items-center rounded-lg bg-[var(--danger)] px-2.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {deleting ? "…" : "Delete"}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmRemoveId(null)}
                      className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--border)] px-2 text-xs font-semibold text-[var(--ink-muted)]"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    {canReread ? (
                      <button
                        type="button"
                        disabled={rereadId !== null || busyId !== null}
                        onClick={() => void reread(doc)}
                        aria-label={(unfinished(doc.sectionProgress) ? "Retry unfinished sections of " : "Re-read ") + doc.name}
                        className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] px-2 text-xs font-semibold text-[var(--osaka)] disabled:opacity-50"
                      >
                        {rereading ? "…" : unfinished(doc.sectionProgress) ? "Retry" : "Re-read"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busyId !== null || rereadId !== null}
                      onClick={() => setConfirmRemoveId(doc.id)}
                      aria-label={`Remove ${doc.name}`}
                      className="inline-flex min-h-[40px] shrink-0 items-center rounded-lg px-2 text-xs font-semibold text-[var(--ink-muted)] transition hover:text-[var(--danger)] disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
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
  const { requireMember, refresh, showToast, bootstrap } = useTrip();
  const forwardingAddress = bootstrap?.forwardingAddress;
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
      subtitle="Add bookings or plans as photos, PDFs, .docx or .xlsx. Export older files as PDF. Originals stay private in Documents. Review plans before adding them to the trip."
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          {forwardingAddress ? (
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 text-sm text-[var(--ink)]">
                Forward bookings to <span className="block break-all font-semibold">{forwardingAddress}</span>
              </p>
              <button
                type="button"
                onClick={() => {
                  if (!navigator.clipboard) return setErr("Select the address to copy it.");
                  void navigator.clipboard.writeText(forwardingAddress)
                    .then(() => showToast("Forwarding address copied"))
                    .catch(() => setErr("Could not copy address."));
                }}
                className="min-h-[44px] shrink-0 rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                Copy
              </button>
            </div>
          ) : (
            <p role="status" className="text-sm text-[var(--ink)]">
              Forwarding unavailable. Paste the booking below or add a file.
              Ask the owner to check Resend receiving and <code className="break-all">BOOKING_FORWARD_ADDRESS</code>.
            </p>
          )}
          <a
            href={profileHref(currentAppPath(pathname, searchParams.toString()))}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
          >
            {bootstrap?.memberEmailVerified ? "Manage confirmed addresses" : "Confirm your sending address first"}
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
          placeholder="Paste a booking email or itinerary"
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
