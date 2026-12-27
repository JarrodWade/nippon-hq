"use client";

import { RenderObservation } from "./RenderObservation";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { CITY_DAYS_MAX, type City, type ImportItem, type TripFolderDocument } from "@/lib/contract";
import { cityLabel } from "@/lib/city-match";
import { reviewAttachment, reviewConnections, reviewWarnings, type ReviewEntry } from "@/lib/import-review";
import { ImportConnections, ImportEditFields } from "./ImportReview";
import { DocumentViewer, folderDocToViewable } from "./DocumentViewer";
import { daysBetween } from "@/lib/dates";
import { categoryForImportItems } from "@/lib/document-category";
import {
  IMPORT_FILE_MAX,
  bookingDates,
  expandedDates,
  importStops,
  rangeCrossesAnotherCity,
} from "@/lib/import-itinerary";
import { parseFlightWhen } from "@/lib/flight-display";
import { apiJson } from "./api";
import { categoryLabel, tripDateLabel } from "./city-theme";
import { documentBadgeInfo, formatFileSize } from "./document-viewer-helpers";
import { isPdfFile, prepareReceiptPhoto } from "./photo";
import { ModalSheet } from "./StationBadge";
import { BedIcon, FlightIcon, PinIcon, TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

const IMPORT_ACCEPT = "image/*,application/pdf,.pdf";

function extractionBadge(doc: TripFolderDocument): { label: string; className: string } {
  const status = doc.extractionStatus ?? "idle";
  if (status === "reading" || status === "queued" || status === "idle") {
    return {
      label: status === "reading" ? "Reading…" : "Queued",
      className: "border-[var(--border)] bg-[var(--surface-input)] text-[var(--ink-muted)]",
    };
  }
  if (status === "needs_attention") {
    return {
      label: "Needs attention",
      className: "border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber-ink)]",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      className: "border-[var(--danger)]/40 bg-[var(--danger-bg)] text-[var(--danger)]",
    };
  }
  return {
    label: "Ready",
    className: "border-[var(--success)]/35 bg-[var(--success)]/12 text-[var(--success)]",
  };
}

function summarizeDocItems(items: ImportItem[]): string {
  if (items.length === 0) return "No items extracted";
  const counts = { flight: 0, hotel: 0, train: 0, idea: 0 };
  for (const item of items) counts[item.kind] += 1;
  const parts: string[] = [];
  if (counts.flight) parts.push(`${counts.flight} ${counts.flight === 1 ? "flight" : "flights"}`);
  if (counts.hotel) parts.push(`${counts.hotel} ${counts.hotel === 1 ? "hotel" : "hotels"}`);
  if (counts.train) parts.push(`${counts.train} ${counts.train === 1 ? "train" : "trains"}`);
  if (counts.idea) parts.push(`${counts.idea} ${counts.idea === 1 ? "event" : "events"}`);
  return parts.join(" · ");
}

export function ImportSheet({
  open,
  cities,
  waitingDocuments = [],
  onClose,
}: {
  open: boolean;
  cities: City[];
  waitingDocuments?: TripFolderDocument[];
  onClose: () => void;
}) {
  const { bootstrap, requireMember, toastUndo, showToast, refresh } = useTrip();
  const exportRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [exportFile, setExportFile] = useState<File | null>(null);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [manualItems, setManualItems] = useState<ImportItem[] | null>(null);
  const [manualSourceDocs, setManualSourceDocs] = useState<TripFolderDocument[]>([]);
  const [edits, setEdits] = useState<Record<string, ImportItem>>({});
  const [original, setOriginal] = useState<{ doc: TripFolderDocument; opener: HTMLElement } | null>(null);
  const [pickedByKey, setPickedByKey] = useState<Record<string, boolean>>({});
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [expandedOriginal, setExpandedOriginal] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [leavingDocId, setLeavingDocId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const recoveryTriggeredRef = useRef<string>("");
  const blobUrlsRef = useRef<Set<string>>(new Set());

  const reviewingFolder = manualItems === null && waitingDocuments.length > 0;
  const folderBatch = useMemo(() => waitingDocuments.slice(0, IMPORT_FILE_MAX), [waitingDocuments]);

  // Flatten pre-extracted items from the waiting batch (preserving doc grouping).
  const folderEntries = useMemo<ReviewEntry[]>(() => {
    const list: ReviewEntry[] = [];
    for (const doc of folderBatch) {
      const extracted = doc.extractedItems ?? [];
      extracted.forEach((item, idx) => {
        list.push({
          key: `${doc.id}:${idx}`,
          docId: doc.id,
          item: { ...item, sourceDocumentId: doc.id },
        });
      });
    }
    return list;
  }, [folderBatch]);

  const manualEntries = useMemo<ReviewEntry[]>(() => {
    if (!manualItems) return [];
    const primaryId = manualSourceDocs.length === 1 ? manualSourceDocs[0]?.id : "";
    return manualItems.map((item, idx) => ({
      key: `manual:${idx}`,
      docId: item.sourceDocumentId ?? primaryId,
      item,
    }));
  }, [manualItems, manualSourceDocs]);

  const docs = reviewingFolder ? folderBatch : manualSourceDocs;
  const activeEntries = useMemo(() => (reviewingFolder ? folderEntries : manualEntries).map(entry => {
    const item = edits[entry.key] ?? entry.item;
    if (item.kind === "idea" && item.departAt) {
      // Older previews used departAt for an activity. Edit the same date that will be saved.
      const { date, time } = parseFlightWhen(item.departAt);
      return { ...entry, docId: item.sourceDocumentId ?? entry.docId, item: {
        ...item, checkIn: item.checkIn || date || null, startTime: item.startTime || time || null, departAt: null,
      } };
    }
    return { ...entry, docId: item.sourceDocumentId ?? entry.docId, item };
  }), [reviewingFolder, folderEntries, manualEntries, edits]);

  const revokeAllBlobUrls = () => {
    for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
    blobUrlsRef.current.clear();
  };

  const reset = () => {
    setText("");
    setFiles([]);
    setExportFile(null);
    revokeAllBlobUrls();
    setPreviewUrls([]);
    setManualItems(null);
    setManualSourceDocs([]);
    setEdits({});
    setOriginal(null);
    setPickedByKey({});
    setApproved({});
    setExpandedOriginal({});
    setBusy(false);
    setRetryingDocId(null);
    setLeavingDocId(null);
    setPreparing(false);
    setErr(null);
    setNote(null);
    recoveryTriggeredRef.current = "";
    if (exportRef.current) exportRef.current.value = "";
  };

  useEffect(() => {
    if (open) reset();
    // Reset only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
      blobUrlsRef.current.clear();
    };
  }, []);

  // Trigger background recovery extraction for any queued/idle/stale waiting documents when opening Review.
  useEffect(() => {
    if (!open || !reviewingFolder) return;
    const needIds = folderBatch
      .filter((doc) => {
        const s = doc.extractionStatus ?? "idle";
        return s === "idle" || s === "queued";
      })
      .map((doc) => doc.id);
    if (needIds.length === 0) return;
    const sig = needIds.join(",");
    if (recoveryTriggeredRef.current === sig) return;
    recoveryTriggeredRef.current = sig;
    void apiJson("/api/documents/extract", {
      method: "POST",
      body: JSON.stringify({ documentIds: needIds, background: true }),
    })
      .then(() => refresh())
      .catch(() => {
        // Polling + Retry handles transient recovery errors.
      });
  }, [open, reviewingFolder, folderBatch, refresh]);

  // While any document in the folder batch is still reading/queued, poll every 2.5s for live progress.
  const readingDocs = folderBatch.filter((doc) => {
    const s = doc.extractionStatus ?? "idle";
    return s === "idle" || s === "queued" || s === "reading";
  });
  const readyDocs = folderBatch.filter((doc) => {
    const s = doc.extractionStatus ?? "idle";
    return s === "ready" || s === "needs_attention";
  });

  useEffect(() => {
    if (!open || !reviewingFolder || readingDocs.length === 0) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [open, reviewingFolder, readingDocs.length, refresh]);

  if (!open) return null;

  const activeItems = activeEntries.map(entry => entry.item);
  const warnings = bootstrap ? reviewWarnings(bootstrap, activeEntries) : new Map<string, string[]>();
  const attachmentOptions = activeEntries.map(({ docId, item }) =>
    reviewAttachment(docs.find(d => d.id === docId), item.attachmentDocumentId, waitingDocuments));
  const pickedArray = activeEntries.map(({ key, docId }, index) => {
    const doc = docs.find(d => d.id === docId);
    if (!doc || doc.extractionStatus === "reading" || attachmentOptions[index]!.unavailable) return false;
    return pickedByKey[key] ?? (!doc.isDuplicate && !warnings.has(key) && doc.extractionStatus !== "needs_attention");
  });
  const { stops } = importStops(activeItems, pickedArray, cities, {});

  const proposals = Array.from(stops.values()).map((stop) => {
    const rawRange = expandedDates(stop.city, stop.dates, stop.city?.dayCount);
    const crosses = rangeCrossesAnotherCity(cities, stop.city, rawRange);
    const tooLong = rawRange && daysBetween(rawRange.startDate, rawRange.endDate) >= CITY_DAYS_MAX;
    return {
      ...stop,
      range: crosses || tooLong ? null : rawRange,
      tooLong: Boolean(tooLong),
      crosses,
    };
  });

  const effectiveSelectedEntries = activeEntries.filter((_, idx) => pickedArray[idx]);
  const connections = bootstrap ? reviewConnections(bootstrap, effectiveSelectedEntries, activeEntries) : [];
  const tripDates = expandedDates(
    bootstrap?.trip,
    effectiveSelectedEntries.flatMap((entry) => bookingDates(entry.item)),
  );

  const uncheckedDateChanges =
    Boolean(tripDates && !approved.trip) ||
    proposals.some(({ key, city, range }) => Boolean(city && range && !approved[key]));

  const attach = async (next: FileList | File[] | null) => {
    const incoming = next ? Array.from(next) : [];
    if (incoming.length === 0) return;
    if (incoming.length + files.length > IMPORT_FILE_MAX) {
      setErr(`Review up to ${IMPORT_FILE_MAX} files at a time.`);
      return;
    }
    setPreparing(true);
    setErr(null);
    try {
      const prepared: File[] = [];
      for (const file of incoming) {
        prepared.push(isPdfFile(file) ? file : await prepareReceiptPhoto(file));
      }
      setManualSourceDocs([]);
      setFiles((current) => [...current, ...prepared]);
      const createdUrls = prepared.map((file) => {
        if (isPdfFile(file)) return "";
        const url = URL.createObjectURL(file);
        blobUrlsRef.current.add(url);
        return url;
      });
      setPreviewUrls((current) => [...current, ...createdUrls]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not read that file.");
    } finally {
      setPreparing(false);
    }
  };

  const onPaste = (event: ClipboardEvent) => {
    const images = Array.from(event.clipboardData.files).filter((entry) => entry.type.startsWith("image/"));
    if (images.length === 0) return;
    event.preventDefault();
    void attach(images);
  };

  const attachExport = async (next: File | null) => {
    if (!next) return;
    setErr(null);
    setNote(null);
    const name = next.name.toLowerCase();
    const zip = name.endsWith(".zip") || next.type === "application/zip" || next.type === "application/x-zip-compressed";
    if (zip) {
      setExportFile(next);
      setText("");
      setNote("iPhone WhatsApp exports are zip files. Review will read the chat text inside.");
      return;
    }
    try {
      const contents = await next.text();
      setExportFile(null);
      setText(contents);
      setNote("Loaded the WhatsApp export. Review strips names and timestamps, then you pick what to save.");
    } catch {
      setErr("Could not read that WhatsApp export.");
    }
  };

  const previewManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    if (files.length + Number(!!text.trim() || !!exportFile) > IMPORT_FILE_MAX) {
      setErr(`Review up to ${IMPORT_FILE_MAX} sources at a time, including pasted text.`);
      return;
    }
    if (!text.trim() && files.length === 0 && !exportFile) {
      setErr("Paste a confirmation, add a WhatsApp export, or add photos or PDFs.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      form.set("text", text);
      for (const file of files) form.append("image", file, file.name);
      if (exportFile) form.set("export", exportFile, exportFile.name);
      const res = await apiJson<{
        items: ImportItem[];
        documents?: TripFolderDocument[];
        whatsapp?: boolean;
        truncated?: boolean;
      }>("/api/import", { method: "POST", body: form });
      setEdits({});
      setOriginal(null);
      setApproved({});
      setManualItems(res.items);
      setPickedByKey({});
      setManualSourceDocs(res.documents ?? []);
      void refresh();
      if (res.whatsapp && res.truncated) {
        setNote("This chat was long, so import read the latest messages.");
      } else if (res.whatsapp) {
        setNote("Read as a WhatsApp chat. Uncheck anything that is not a trip detail.");
      } else if (res.truncated) {
        setNote("Document was long; double-check all items against the original.");
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not read that.");
    } finally {
      setBusy(false);
    }
  };

  const retryDoc = async (docId: string) => {
    if (!requireMember()) return;
    setRetryingDocId(docId);
    setErr(null);
    try {
      await apiJson(`/api/documents/${encodeURIComponent(docId)}/extract`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setEdits(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(docId + ":"))));
      setPickedByKey(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(docId + ":"))));
      setApproved({});
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not re-read that document.");
    } finally {
      setRetryingDocId(null);
    }
  };

  const leaveSingleDoc = async (doc: TripFolderDocument) => {
    if (!requireMember()) return;
    setLeavingDocId(doc.id);
    setErr(null);
    try {
      await apiJson("/api/import/save", {
        method: "POST",
        body: JSON.stringify({
          documentIds: [doc.id],
          leaveDocumentIds: [doc.id],
          waiting: true,
          items: [],
          leaveCategory: categoryForImportItems(doc.extractedItems ?? []),
          approved: [],
        }),
      });
      await refresh();
      showToast(`Left "${doc.name}" in Documents`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not update that document.");
    } finally {
      setLeavingDocId(null);
    }
  };

  const save = async (leaveAll = false) => {
    if (!requireMember()) return;
    if (!leaveAll && effectiveSelectedEntries.length === 0) return;
    setBusy(true);
    setErr(null);
    try {
      if (leaveAll) {
        const leaveIds = reviewingFolder
          ? readyDocs.map((d) => d.id)
          : manualSourceDocs.map((d) => d.id);
        const idsToSend = leaveIds.length > 0 ? leaveIds : folderBatch.map((d) => d.id);
        if (idsToSend.length === 0) return;
        await apiJson("/api/import/save", {
          method: "POST",
          body: JSON.stringify({
            documentIds: idsToSend,
            leaveDocumentIds: idsToSend,
            waiting: reviewingFolder,
            items: [],
            leaveCategory: categoryForImportItems(activeItems),
            approved: [],
          }),
        });
        reset();
        onClose();
        await refresh();
        return;
      }

      const selectedItems = effectiveSelectedEntries.map((entry) => ({
        ...entry.item,
        sourceDocumentId: entry.docId,
      }));
      const savedDocIds = [...new Set(selectedItems.map((item) => item.sourceDocumentId).filter(Boolean))] as string[];
      const { changeId } = await apiJson<{ changeId: number | null }>("/api/import/save", {
        method: "POST",
        body: JSON.stringify({
          documentIds: savedDocIds,
          waiting: reviewingFolder,
          items: selectedItems,
          approved: Object.keys(approved).filter((key) => approved[key]),
        }),
      });

      const remainingWaiting = reviewingFolder
        ? waitingDocuments.filter(doc => !savedDocIds.includes(doc.id) && !selectedItems.some(item => item.attachmentDocumentId === doc.id)).length
        : 0;
      toastUndo(
        remainingWaiting > 0
          ? `Saved · ${remainingWaiting} ${remainingWaiting === 1 ? "document" : "documents"} still waiting`
          : "Imported",
        changeId,
      );
      if (remainingWaiting === 0) {
        reset();
        onClose();
      } else {
        setApproved({});
      }
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save the import.");
    } finally {
      setBusy(false);
    }
  };

  const renderItemRow = (entry: ReviewEntry, flatIdx: number) => {
    const { item, key } = entry;
    const isChecked = pickedArray[flatIdx];
    const issues = warnings.get(key) ?? [];
    const source = docs.find(doc => doc.id === entry.docId);
    const { choices: attachments, unavailable } = attachmentOptions[flatIdx]!;
    const change = (value: ImportItem) => {
      setEdits(current => ({ ...current, [key]: value }));
      if (!isChecked) setPickedByKey(current => ({ ...current, [key]: false }));
      setApproved({});
    };
    return (
      <div key={key} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)]/40 p-2.5">
        <RenderObservation surface="review" id={entry.docId} kind={item.kind} index={flatIdx} />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={isChecked}
            disabled={busy || !source || unavailable || !!retryingDocId}
            onChange={(e) => {
              setApproved({});
              setPickedByKey((current) => ({ ...current, [key]: e.target.checked }));
            }}
            className="mt-1"
          />
          <span className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase text-[var(--ink-muted)]">
              {item.kind === "flight" ? (
                <FlightIcon className="h-3.5 w-3.5" />
              ) : item.kind === "hotel" ? (
                <BedIcon className="h-3.5 w-3.5" />
              ) : item.kind === "train" ? (
                <TrainIcon className="h-3.5 w-3.5" />
              ) : (
                <PinIcon className="h-3.5 w-3.5" />
              )}
              {item.kind === "idea" ? categoryLabel(item.category ?? "events") : item.kind}
            </span>
            <span className="block break-words text-sm font-bold text-[var(--ink)]">{item.title}</span>
            <span className="block text-xs text-[var(--ink-secondary)] [overflow-wrap:anywhere]">
              {item.kind === "flight" || item.kind === "train" ? <>
                <span className="block">{item.fromPlace || "Origin unclear"} → {item.toPlace || "Destination unclear"}</span>
                <span className="block">{[item.departAt || (item.kind === "train" && item.checkIn) || "Departure unclear",
                  item.arriveAt || "Arrival unclear"].map(value => value.replace("T", " ").replace(/(\d\d:\d\d):00$/, "$1")).join(" → ")}</span>
                {[item.car && "Car " + item.car, item.seat && "Seat " + item.seat, item.confirmation].filter(Boolean).join(" · ")}
              </> : <>
                <span className="block">{[item.area, item.city && !item.area?.includes(item.city) && item.city].filter(Boolean).join(" · ")}</span>
                {item.kind === "idea"
                  ? [item.checkIn || "Backlog", item.startTime].filter(Boolean).join(" · ")
                  : [[item.checkIn || "Check-in unclear", item.checkInTime].filter(Boolean).join(" "),
                    [item.checkOut || "Checkout unclear", item.checkOutTime].filter(Boolean).join(" ")].join(" → ")}
              </>}
            </span>
          </span>
        </label>
        {issues.map(issue => <p key={issue} className="mt-1 text-xs text-[var(--amber-ink)]">{issue}</p>)}
        {!reviewingFolder && <>
          {docs.length > 1 && <label className="mt-2 block text-xs font-semibold">Source
            <select className="mt-1 block min-h-11 w-full rounded-lg bg-[var(--surface)] px-2 text-base"
              disabled={busy} value={entry.docId} onChange={e => {
                change({ ...item, sourceDocumentId: e.target.value });
                setPickedByKey(current => ({ ...current, [key]: false }));
              }}>
              <option value="">Choose source</option>
              {docs.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
            </select>
          </label>}
          {source?.isDuplicate && <p className="text-xs text-[var(--amber-ink)]">Duplicate source on this trip.</p>}
          {source && <button type="button" className="journey-action max-w-full" onClick={e => setOriginal({ doc: source, opener: e.currentTarget })}>
            <span className="truncate">View original · {source.name}</span>
          </button>}
        </>}
        {unavailable && <p className="mt-2 text-xs text-[var(--amber-ink)]">
          This attachment is unavailable. Choose a source, then select the item again.
        </p>}
        {(attachments.length > 0 || unavailable) && <label className="mt-2 block text-xs font-semibold">Attach original
          <select className="mt-1 block min-h-11 w-full rounded-lg bg-[var(--surface)] px-2 text-base"
            disabled={busy} value={item.attachmentDocumentId ?? ""}
            onChange={e => change({ ...item, attachmentDocumentId: e.target.value || null })}>
            {unavailable && <option disabled value={item.attachmentDocumentId!}>Choose source</option>}
            <option value="">Email only</option>
            {attachments.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
          </select>
        </label>}
        <ImportEditFields item={item} disabled={busy || !!retryingDocId} onChange={change} />
      </div>
    );
  };

  const renderProposalsAndFooter = () => (
    <div className="space-y-3 pt-1">
      <datalist id="import-cities">{cities.map(city => <option key={city.id} value={cityLabel(cities, city)} />)}</datalist>
      {activeEntries.length > 0 && !effectiveSelectedEntries.length && <p className="text-xs text-[var(--ink-secondary)]">Select an item to save it to Journey.</p>}
      {proposals.map((proposal) => {
        const showRow = !proposal.city || Boolean(proposal.range) || proposal.tooLong;
        if (!showRow) return null;
        return (
          <div
            key={proposal.key}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2"
          >
            {!proposal.city || proposal.range ? (
              <label className="flex min-h-[40px] items-start gap-2.5 text-sm font-semibold text-[var(--ink)]">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={approved[proposal.key] ?? false}
                  onChange={(e) =>
                    setApproved((current) => ({ ...current, [proposal.key]: e.target.checked }))
                  }
                  className="mt-1"
                />
                <span>
                  {proposal.city ? "Update dates for " : "Add "}
                  {proposal.displayName}
                  {proposal.range ? ` · ${tripDateLabel(proposal.range)}` : ""}
                  {!proposal.city && proposal.source === "flights" ? " (from flights)" : ""}
                </span>
              </label>
            ) : null}
            {proposal.tooLong ? (
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                This exceeds the {CITY_DAYS_MAX} day city limit. Journey keeps each booking’s dates.
              </p>
            ) : null}
          </div>
        );
      })}

      {tripDates ? (
        <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm font-semibold text-[var(--ink)]">
          <input
            type="checkbox"
            disabled={busy}
            checked={approved.trip ?? false}
            onChange={(e) => setApproved((current) => ({ ...current, trip: e.target.checked }))}
          />
          <span>
            {bootstrap?.trip.startDate ? "Extend" : "Set"} trip dates · {tripDateLabel(tripDates)}
          </span>
        </label>
      ) : null}

      {uncheckedDateChanges ? (
        <p className="text-xs text-[var(--ink-muted)]">
          Journey keeps each item’s date even if you leave trip or city dates unchanged.
        </p>
      ) : null}
      {note ? <p className="text-xs text-[var(--ink-muted)]">{note}</p> : null}
      {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}

      {effectiveSelectedEntries.length > 0 ? (
        <button
          type="button"
          disabled={busy || !!retryingDocId || !!leavingDocId}
          onClick={() => void save(false)}
          className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
        >
          {busy
            ? "Saving…"
            : `Save selected (${effectiveSelectedEntries.length})`}
        </button>
      ) : null}

      {reviewingFolder ? (
        readyDocs.length > 0 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(true)}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
          >
            Leave ready documents in Documents
          </button>
        ) : null
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setManualItems(null);
            setPickedByKey({});
            setErr(null);
            setNote(null);
          }}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)]"
        >
          Back to the text
        </button>
      )}
    </div>
  );

  return (
    <ModalSheet
      open
      title={reviewingFolder ? "Review documents" : "Add documents"}
      subtitle={
        reviewingFolder
          ? "Check each original. Only selected items are added. Unselected documents stay waiting."
          : "Paste a confirmation or WhatsApp chat, or add an export, photos, or PDFs, then review before saving. Files stay in Documents."
      }
      onClose={onClose}
    >
      {reviewingFolder ? (
        <div className="space-y-3">
          {/* Live background extraction progress bar */}
          {readingDocs.length > 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink)]">
                <span>
                  {readyDocs.length} of {folderBatch.length} ready · Reading {readingDocs.length}…
                </span>
                <span className="tabular-nums text-[var(--ink-muted)]">
                  {Math.round((readyDocs.length / Math.max(1, folderBatch.length)) * 100)}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-input)]">
                <div
                  className="h-full rounded-full bg-[var(--tokyo)] transition-all duration-300"
                  style={{ width: `${Math.max(10, Math.round((readyDocs.length / Math.max(1, folderBatch.length)) * 100))}%` }}
                />
              </div>
            </div>
          ) : null}

          {waitingDocuments.length > folderBatch.length ? (
            <p className="text-xs text-[var(--ink-muted)]">
              Showing {folderBatch.length} of {waitingDocuments.length} waiting documents. The rest will stay waiting.
            </p>
          ) : null}

          <ImportConnections groups={connections} docs={docs} />
          {/* Per-document review cards */}
          <div className="space-y-3">
            {folderBatch.map((doc) => {
              const badge = extractionBadge(doc);
              const docEntries = activeEntries
                .map((entry, flatIdx) => ({ entry, flatIdx }))
                .filter(({ entry }) => entry.docId === doc.id);
              const status = doc.extractionStatus ?? "idle";
              const isReading = status === "idle" || status === "queued" || status === "reading";
              const showOrig = Boolean(expandedOriginal[doc.id]);
              return (
                <div
                  key={doc.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[var(--ink)]">{doc.name}</p>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                        {isReading
                          ? "Reading full document…"
                          : summarizeDocItems(docEntries.map(row => row.entry.item))}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {doc.isDuplicate ? (
                    <p className="mt-2 rounded-lg border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--amber-ink)]">
                      Duplicate of an existing document on this trip (unchecked by default).
                    </p>
                  ) : null}

                  {doc.extractionError ? (
                    <p className="mt-2 text-xs text-[var(--danger)]">{doc.extractionError}</p>
                  ) : null}

                  {(doc.extractionWarnings ?? []).length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {(doc.extractionWarnings ?? []).map((warning, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-1.5 text-xs text-[var(--amber-ink)]"
                        >
                          {warning}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {docEntries.length > 0 ? (
                    <div className="mt-2.5 space-y-2">
                      {docEntries.map(({ entry, flatIdx }) => renderItemRow(entry, flatIdx))}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOriginal((cur) => ({ ...cur, [doc.id]: !cur[doc.id] }))
                      }
                      className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--ink-secondary)]"
                    >
                      {showOrig ? "Hide original" : "View original"}
                    </button>
                    {status === "failed" || status === "needs_attention" ? (
                      <button
                        type="button"
                        disabled={retryingDocId === doc.id || busy}
                        onClick={() => void retryDoc(doc.id)}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--osaka)] disabled:opacity-50"
                      >
                        {retryingDocId === doc.id ? "Re-reading…" : "Retry"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={leavingDocId === doc.id || busy}
                      onClick={() => void leaveSingleDoc(doc)}
                      className="ml-auto inline-flex min-h-[34px] items-center rounded-lg px-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
                    >
                      {leavingDocId === doc.id ? "Saving…" : "Leave in Documents"}
                    </button>
                  </div>

                  {showOrig ? (
                    <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--ink-muted)]">
                      {doc.kind === "email" ? (
                        <pre className="whitespace-pre-wrap break-words font-sans">{doc.body || "(Empty email)"}</pre>
                      ) : doc.imageId ? (
                        <a
                          href={`/api/images/${encodeURIComponent(doc.imageId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--osaka)] underline"
                        >
                          Open {doc.name}
                        </a>
                      ) : (
                        <p>No preview available.</p>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {renderProposalsAndFooter()}
        </div>
      ) : manualItems === null ? (
        <form onSubmit={(e) => void previewManual(e)} onPaste={onPaste} className="space-y-3">
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (exportFile) setExportFile(null);
            }}
            rows={6}
            placeholder="Hotel confirmation, flight, train ticket, activities, email, or a WhatsApp export"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
          />
          <input
            ref={exportRef}
            type="file"
            accept=".txt,.zip,text/plain,application/zip,application/x-zip-compressed"
            className="hidden"
            onChange={(e) => void attachExport(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            disabled={preparing || busy}
            onClick={() => exportRef.current?.click()}
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)] disabled:opacity-50"
          >
            {exportFile ? "Replace WhatsApp export" : "Add a WhatsApp export"}
          </button>
          <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]">
            {preparing ? "Preparing files..." : "Add files"}
            <input
              type="file"
              accept={IMPORT_ACCEPT}
              multiple
              disabled={preparing || busy}
              aria-label="Add files"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => {
                const selected = e.target.files;
                void attach(selected);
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
              disabled={preparing || busy}
              aria-label="Choose Photo from Library"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => {
                const selected = e.target.files;
                void attach(selected);
                e.target.value = "";
              }}
            />
          </label>
          <p className="text-xs text-[var(--ink-muted)]">Select several photos or PDFs at once.</p>
          {exportFile ? (
            <p className="text-xs text-[var(--ink-muted)]">
              Using {exportFile.name}. In WhatsApp: group name, Export chat, Without media.
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              From the group: Export chat, Without media. Android shares a .txt file. iPhone shares a zip. You can also paste messages here.
            </p>
          )}
          {files.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {files.map((file, index) => {
                const previewUrl = previewUrls[index];
                const badge = documentBadgeInfo({ mime: file.type || "application/pdf", name: file.name });
                const sizeLabel = formatFileSize(file.size);
                return (
                  <div
                    key={`${file.name}-${file.size}-${index}`}
                    className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"
                  >
                    {previewUrl ? (
                      <div className="overflow-hidden rounded-lg bg-[var(--surface-elevated)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={previewUrl}
                          alt={file.name}
                          loading="lazy"
                          decoding="async"
                          className="h-24 w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-24 flex-col items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-center">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badge.badgeClass}`}
                        >
                          {badge.shortLabel}
                        </span>
                        <p className="mt-1.5 w-full truncate text-xs font-semibold text-[var(--ink)]">{file.name}</p>
                        {sizeLabel ? (
                          <p className="mt-0.5 text-[10px] tabular-nums text-[var(--ink-muted)]">{sizeLabel}</p>
                        ) : null}
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="min-w-0 truncate text-[11px] text-[var(--ink-muted)]">
                        {previewUrl ? file.name : sizeLabel || badge.label}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${file.name}`}
                        onClick={() => {
                          const url = previewUrls[index];
                          if (url) {
                            URL.revokeObjectURL(url);
                            blobUrlsRef.current.delete(url);
                          }
                          setPreviewUrls((current) => current.filter((_, i) => i !== index));
                          setFiles((current) => current.filter((_, i) => i !== index));
                        }}
                        className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg px-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[var(--danger-bg)]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">You can also paste photos into this sheet.</p>
          )}
          {note ? <p className="text-xs text-[var(--ink-muted)]">{note}</p> : null}
          {bootstrap?.status.llm === "demo" ? (
            <p className="text-xs text-[var(--ink-muted)]">
              Paste the confirmation text. Screenshot reading needs the trip assistant.
            </p>
          ) : null}
          {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
          <button
            type="submit"
            disabled={busy || preparing}
            className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "Reading..." : "Review"}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <ImportConnections groups={connections} docs={docs} />
          {original && <DocumentViewer documents={[folderDocToViewable(original.doc)]} initialIndex={0} opener={original.opener} onClose={() => setOriginal(null)} />}
          {activeEntries.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">Nothing clear enough to import.</p>
          ) : (
            activeEntries.map((entry, idx) => renderItemRow(entry, idx))
          )}
          {renderProposalsAndFooter()}
        </div>
      )}
    </ModalSheet>
  );
}
