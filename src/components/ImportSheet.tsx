"use client";

import { RenderObservation } from "./RenderObservation";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { CITY_DAYS_MAX, type City, type ImportItem, type TripFolderDocument } from "@/lib/contract";
import { cityLabel } from "@/lib/city-match";
import { daysBetween } from "@/lib/dates";
import { categoryForImportItems } from "@/lib/document-category";
import {
  IMPORT_FILE_MAX,
  activityDay,
  bookingDates,
  expandedDates,
  planImportStops,
  rangeCrossesAnotherCity,
} from "@/lib/import-itinerary";
import { trainDateFromWhen, trainTimeFromWhen } from "@/lib/train-import";
import { apiJson } from "./api";
import { tripDateLabel } from "./city-theme";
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

type FlatItemEntry = {
  key: string;
  docId: string;
  item: ImportItem;
};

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
  const [choices, setChoices] = useState<Record<string, string>>({});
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
  const folderEntries = useMemo<FlatItemEntry[]>(() => {
    const list: FlatItemEntry[] = [];
    for (const doc of folderBatch) {
      const extracted = doc.extractedItems ?? [];
      extracted.forEach((item, idx) => {
        list.push({
          key: `${doc.id}:${idx}`,
          docId: doc.id,
          item: { ...item, sourceDocumentId: item.sourceDocumentId ?? doc.id },
        });
      });
    }
    return list;
  }, [folderBatch]);

  const manualEntries = useMemo<FlatItemEntry[]>(() => {
    if (!manualItems) return [];
    const primaryId = manualSourceDocs[0]?.id ?? "manual";
    return manualItems.map((item, idx) => ({
      key: `manual:${idx}`,
      docId: item.sourceDocumentId ?? primaryId,
      item,
    }));
  }, [manualItems, manualSourceDocs]);

  const activeEntries = reviewingFolder ? folderEntries : manualEntries;
  const activeItems = useMemo(() => activeEntries.map((entry) => entry.item), [activeEntries]);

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
    setChoices({});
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

  // Initialize default selection for newly extracted items (duplicates default unchecked).
  useEffect(() => {
    if (!open || !reviewingFolder) return;
    setPickedByKey((current) => {
      let changed = false;
      const next = { ...current };
      const duplicateByDoc = new Map(folderBatch.map((doc) => [doc.id, Boolean(doc.isDuplicate)]));
      for (const entry of folderEntries) {
        if (!(entry.key in next)) {
          next[entry.key] = !duplicateByDoc.get(entry.docId);
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [open, reviewingFolder, folderBatch, folderEntries]);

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

  const pickedArray = activeEntries.map((entry) => pickedByKey[entry.key] ?? true);
  const choicesByIndex: Record<number, string> = {};
  activeEntries.forEach((entry, idx) => {
    if (choices[entry.key] !== undefined) choicesByIndex[idx] = choices[entry.key]!;
  });

  const { stops, missing, itemStopKey } = planImportStops(activeItems, pickedArray, cities, choicesByIndex);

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

  // Items bound to an unapproved split-city stop (e.g. Andaz Tokyo when Tokyo (2) is declined)
  // are safely deferred instead of blocking the rest of the batch!
  const deferredItemIndexes = new Set<number>();
  const deferredDocMap = new Map<string, string>();
  for (const proposal of proposals) {
    if (!proposal.city && proposal.isSplitReturn && !approved[proposal.key]) {
      const rangeLabel = proposal.range ? tripDateLabel(proposal.range) : null;
      const reason = rangeLabel
        ? `Needs a ${proposal.name} (${rangeLabel}) stop to attach`
        : `Needs a ${proposal.displayName} stop to attach`;
      for (const idx of proposal.indexes) {
        deferredItemIndexes.add(idx);
        const docId = activeEntries[idx]?.docId;
        if (docId) deferredDocMap.set(docId, reason);
      }
    }
  }

  const effectiveSelectedEntries = activeEntries.filter((_, idx) => pickedArray[idx] && !deferredItemIndexes.has(idx));
  const tripDates = expandedDates(
    bootstrap?.trip,
    effectiveSelectedEntries.flatMap((entry) => bookingDates(entry.item)),
  );

  // Only non-split unapproved new cities or hotels with no city block saving.
  const needsCity =
    missing.length > 0 ||
    proposals.some((p) => !p.city && !p.isSplitReturn && p.indexes.length > 0 && !approved[p.key]);

  const droppedActivityDates = proposals.some(({ key, city, range, indexes }) => {
    const effectiveStart = approved[key] && range ? range.startDate : city?.startDate ?? null;
    const effectiveDays =
      approved[key] && range ? daysBetween(range.startDate, range.endDate) + 1 : city?.dayCount ?? 0;
    const effectiveCity = city
      ? { ...city, startDate: effectiveStart, dayCount: effectiveDays }
      : effectiveStart
        ? ({ id: "", name: "", startDate: effectiveStart, dayCount: effectiveDays } as City)
        : undefined;
    return indexes.some((idx) => {
      if (deferredItemIndexes.has(idx)) return false;
      const item = activeItems[idx];
      return item && item.kind === "idea" && bookingDates(item).length > 0 && activityDay(effectiveCity, item) === null;
    });
  });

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
      setChoices({});
      setApproved({});
      setManualItems(res.items);
      const nextPicked: Record<string, boolean> = {};
      res.items.forEach((_, idx) => {
        nextPicked[`manual:${idx}`] = true;
      });
      setPickedByKey(nextPicked);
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
    if (!leaveAll && (needsCity || effectiveSelectedEntries.length === 0)) return;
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
        city: choices[entry.key] ?? entry.item.city,
        sourceDocumentId: entry.docId,
      }));
      const savedDocIds = [...new Set(selectedItems.map((item) => item.sourceDocumentId).filter(Boolean))] as string[];
      const deferredDocuments = [...deferredDocMap.entries()]
        .filter(([id]) => !savedDocIds.includes(id))
        .map(([id, noteText]) => ({ id, note: noteText }));
      const documentIds =
        savedDocIds.length > 0
          ? savedDocIds
          : manualSourceDocs.map((doc) => doc.id);

      const { changeId } = await apiJson<{ changeId: number | null }>("/api/import/save", {
        method: "POST",
        body: JSON.stringify({
          documentIds,
          deferredDocuments,
          waiting: reviewingFolder,
          items: selectedItems,
          approved: Object.keys(approved).filter((key) => approved[key]),
        }),
      });

      const remainingWaiting = reviewingFolder
        ? waitingDocuments.filter((doc) => !savedDocIds.includes(doc.id)).length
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

  const renderItemRow = (entry: FlatItemEntry, flatIdx: number) => {
    const { item, key } = entry;
    const isChecked = pickedByKey[key] ?? true;
    const isDeferred = deferredItemIndexes.has(flatIdx);
    const stopKey = itemStopKey.get(flatIdx);
    const stop = stopKey ? stops.get(stopKey) : undefined;

    return (
      <div
        key={key}
        className={`rounded-xl border p-2.5 ${
          isDeferred
            ? "border-[var(--amber-border)] bg-[var(--amber-bg)]/50"
            : "border-[var(--border)] bg-[var(--bg)]/40"
        }`}
      >
        <RenderObservation surface="review" id={entry.docId} kind={item.kind} index={flatIdx} />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={isChecked}
            disabled={busy}
            onChange={(e) => {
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
              {item.kind === "idea" ? "activity" : item.kind}
            </span>
            <span className="block break-words text-sm font-bold text-[var(--ink)]">{item.title}</span>
            {item.kind === "flight" ? (
              <span className="block text-xs text-[var(--ink-muted)]">
                {[item.fromPlace, item.toPlace].filter(Boolean).join(" → ")}
                {item.departAt ? ` · ${item.departAt}` : ""}
                {item.confirmation ? ` · ${item.confirmation}` : ""}
              </span>
            ) : item.kind === "train" ? (
              <span className="block text-xs text-[var(--ink-muted)]">
                {[
                  [item.fromPlace, item.toPlace].filter(Boolean).join(" to "),
                  trainDateFromWhen(item.departAt),
                  [trainTimeFromWhen(item.departAt), trainTimeFromWhen(item.arriveAt)].filter(Boolean).join(" → "),
                  item.car ? `Car ${item.car}` : "",
                  item.seat ? `Seat ${item.seat}` : "",
                  item.confirmation,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : (
              <span className="block text-xs text-[var(--ink-muted)]">
                {[
                  item.city,
                  item.area,
                  item.checkIn && item.checkOut ? `${item.checkIn} to ${item.checkOut}` : item.checkIn,
                  item.startTime,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </span>
        </label>

        {isDeferred && stop ? (
          <p className="mt-1.5 text-xs font-medium text-[var(--amber-ink)]">
            Check &ldquo;Add {stop.displayName}&rdquo; below to include this booking, or leave it unchecked to keep it waiting in Documents.
          </p>
        ) : null}

        {isChecked && (item.kind === "hotel" || item.kind === "idea") ? (
          <label className="mt-2 block text-xs font-semibold">
            City {item.kind === "idea" ? "(optional)" : ""}
            <input
              className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--ink)]"
              list="import-cities"
              maxLength={80}
              disabled={busy}
              placeholder="Choose or type a city"
              value={choices[key] ?? item.city ?? ""}
              onChange={(e) => {
                setChoices((current) => ({ ...current, [key]: e.target.value }));
              }}
            />
          </label>
        ) : null}
      </div>
    );
  };

  const renderProposalsAndFooter = () => (
    <div className="space-y-3 pt-1">
      <datalist id="import-cities">
        {cities.map((city) => (
          <option key={city.id} value={cityLabel(cities, city)} />
        ))}
      </datalist>

      {missing.length > 0 ? (
        <p className="text-sm text-[var(--amber-ink)]">Choose a city for each selected hotel or uncheck it.</p>
      ) : null}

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
            {!proposal.city && proposal.isSplitReturn && !approved[proposal.key] && proposal.indexes.length > 0 ? (
              <p className="mt-1 pl-6 text-xs text-[var(--amber-ink)]">
                If left unchecked, bookings for {proposal.displayName} will stay waiting in Documents while your other bookings save.
              </p>
            ) : null}
            {proposal.tooLong ? (
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                This spans more than {CITY_DAYS_MAX} days. Split the visit to schedule these dates.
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

      {droppedActivityDates ? (
        <p className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-xs text-[var(--amber-ink)]">
          Some activity dates fall outside the city&apos;s dates and will be saved to backlog unless you update city dates above.
        </p>
      ) : null}
      {!droppedActivityDates && uncheckedDateChanges ? (
        <p className="text-xs text-[var(--ink-muted)]">
          Unchecked date expansions will save bookings outside the current trip or city dates.
        </p>
      ) : null}
      {note ? <p className="text-xs text-[var(--ink-muted)]">{note}</p> : null}
      {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}

      {effectiveSelectedEntries.length > 0 ? (
        <button
          type="button"
          disabled={busy || needsCity}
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
          ? "Each document is read individually. Save what you want — anything unread or unchecked stays waiting."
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

          {/* Per-document review cards */}
          <div className="space-y-3">
            {folderBatch.map((doc) => {
              const badge = extractionBadge(doc);
              const docEntries = folderEntries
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
                          : summarizeDocItems(doc.extractedItems ?? [])}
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
          {manualEntries.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">Nothing clear enough to import.</p>
          ) : (
            manualEntries.map((entry, idx) => renderItemRow(entry, idx))
          )}
          {renderProposalsAndFooter()}
        </div>
      )}
    </ModalSheet>
  );
}
