"use client";

import { RenderObservation } from "./RenderObservation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { CITY_DAYS_MAX, type City, type ImportItem, type SectionProgress, type TripFolderDocument } from "@/lib/contract";
import { cityLabel } from "@/lib/city-match";
import { stayYearFromFilename } from "@/lib/import-hotels";
import { importedDrive } from "@/lib/import-intent";
import { reviewBatch, reviewAttachment, reviewConnections, reviewWarnings, suggestedCheckouts, type CheckoutSuggestion, type ReviewEntry } from "@/lib/import-review";
import { evidence, recommendedPicks, reviewSelection } from "./import-selection";
import { bookingItem } from "@/lib/import-booking";
import { defaultTravelers, differentPassenger, outOfTrip, scheduleOnly } from "@/lib/import-recommendations";
import { ImportConnections, ImportEditFields, ImportTravelers } from "./ImportReview";
import { DocumentViewer } from "./DocumentViewer";
import { ImportProgress, ReviewProgress, interruptedRead, processingDocument } from "./ImportProgress";
import { ImportYear } from "./ImportYear";
import {
  applyReviewYear, changeKind, documentEntries, legacyHotel, sectionSummary, unfinished, validStayDates, yearSuggestion,
} from "./import-draft";
import { daysBetween } from "@/lib/dates";
import { categoryForImportItems } from "@/lib/document-category";
import {
  IMPORT_FILE_MAX,
  IMPORT_ITEM_MAX,
  bookingDates,
  expandedDates,
  importStops,
  rangeCrossesAnotherCity,
} from "@/lib/import-itinerary";
import { parseFlightWhen } from "@/lib/flight-display";
import { apiJson } from "./api";
import { categoryLabel, tripDateLabel } from "./city-theme";
import { documentBadgeInfo, folderDocToViewable, formatFileSize } from "./document-viewer-helpers";
import { EXCEL, WORD, officeMime, legacyOffice, OFFICE_HELP } from "@/lib/office";
import { isPdfFile, prepareReceiptPhoto } from "./photo";
import { ModalSheet } from "./StationBadge";
import { BedIcon, FlightIcon, PinIcon, TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

const IMPORT_ACCEPT = `image/*,application/pdf,.pdf,.docx,.xlsx,${WORD},${EXCEL}`;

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
  if (counts.idea) parts.push(`${counts.idea} ${counts.idea === 1 ? "activity" : "activities"}`);
  return parts.join(" · ");
}

export function ImportSheet({
  open,
  cities,
  initialFile,
  waitingDocuments = [],
  onClose,
}: {
  open: boolean;
  cities: City[];
  initialFile?: File;
  waitingDocuments?: TripFolderDocument[];
  onClose: () => void;
}) {
  const { bootstrap, requireMember, toastUndo, showToast, refresh, poll } = useTrip();
  const exportRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [exportFile, setExportFile] = useState<File | "chat-text" | null>(null);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [manualItems, setManualItems] = useState<ImportItem[] | null>(null);
  const [manualSourceDocs, setManualSourceDocs] = useState<TripFolderDocument[]>([]);
  const [share, setShare] = useState<Record<string, boolean>>({});
  const previewRequest = useRef<AbortController | null>(null);
  const draftVersion = useRef(0);
  const [manualProgress, setManualProgress] = useState<SectionProgress>();
  const [manualTruncated, setManualTruncated] = useState(false);
  const [manualWarnings, setManualWarnings] = useState<string[]>([]);
  const [manualDates, setManualDates] = useState<Record<string, boolean | "checkoutCleared">>({});
  const [appliedYears, setAppliedYears] = useState<Record<string, number>>({});
  const [edits, setEdits] = useState<Record<string, ImportItem>>({});
  const [original, setOriginal] = useState<{ doc: TripFolderDocument; opener: HTMLElement } | null>(null);
  const [selectionEdited, setSelectionEdited] = useState(false);
  const [pickedByKey, setPickedByKey] = useState<Record<string, boolean>>({});
  // Unchecked plans can stay waiting. Ignored rows are dismissed when the review is saved.
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [omitted, setOmitted] = useState<Record<string, boolean>>({});
  const [approved, setApproved] = useState<Record<string, string>>({});
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [leavingDocId, setLeavingDocId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [reviewTime, setReviewTime] = useState(() => Date.now());
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const recoveryTriggeredRef = useRef<string>("");
  const blobUrlsRef = useRef<Set<string>>(new Set());

  const reviewingFolder = manualItems === null && waitingDocuments.length > 0;
  const folderBatch = useMemo(() => reviewBatch(waitingDocuments), [waitingDocuments]);

  // Flatten pre-extracted items from the waiting batch (preserving doc grouping).
  const folderEntries = useMemo(() => folderBatch.flatMap(documentEntries), [folderBatch]);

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
  const allDrafts = useMemo(() => (reviewingFolder ? folderEntries : manualEntries.filter(e => !savedKeys.has(e.key))).map(entry => {
    const edit = edits[entry.key];
    const item = edit?.participantIds !== undefined ? edit :
      defaultTravelers(edit ?? entry.item, bootstrap?.members ?? [], bootstrap?.me?.id);
    if (item.kind === "idea" && item.departAt) {
      // Older previews used departAt for an activity. Edit the same date that will be saved.
      const { date, time } = parseFlightWhen(item.departAt);
      return { ...entry, docId: item.sourceDocumentId ?? entry.docId, item: {
        ...item, checkIn: item.checkIn || date || null, startTime: item.startTime || time || null, departAt: null,
      } };
    }
    return { ...entry, docId: item.sourceDocumentId ?? entry.docId, item };
  }), [reviewingFolder, folderEntries, manualEntries, edits, bootstrap?.members, bootstrap?.me?.id, savedKeys]);

  const revokeAllBlobUrls = () => {
    for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
    blobUrlsRef.current.clear();
  };

  const reset = () => {
    draftVersion.current++;
    previewRequest.current?.abort();
    setShare({});
    setText("");
    setFiles([]);
    setExportFile(null);
    revokeAllBlobUrls();
    setPreviewUrls([]);
    setManualItems(null);
    setSavedKeys(new Set());
    setIgnored(new Set());
    setManualSourceDocs([]);
    setEdits({});
    setAppliedYears({});
    setManualDates({});
    setManualProgress(undefined);
    setManualTruncated(false);
    setManualWarnings([]);
    setOriginal(null);
    setPickedByKey({});
    setOmitted({});
    setSelectionEdited(false);
    setApproved({});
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
    reset();
    if (open && initialFile) void attach([initialFile]);
    // Release private originals on dismissal too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bootstrap?.me?.id]);

  useEffect(() => {
    return () => {
      draftVersion.current++;
      previewRequest.current?.abort();
      for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
      blobUrlsRef.current.clear();
    };
  }, []);

  // Recover queued documents automatically. Stalled reads expose an explicit retry.
  useEffect(() => {
    if (!open || !reviewingFolder || retryingDocId) return;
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
  }, [open, reviewingFolder, folderBatch, refresh, retryingDocId]);

  // While any document in the folder batch is still reading/queued, poll every 2.5s for live progress.
  const readingDocs = folderBatch.filter(processingDocument);
  const readyDocs = folderBatch.filter((doc) => {
    const s = doc.extractionStatus ?? "idle";
    return s === "ready" || s === "needs_attention";
  });

  useEffect(() => {
    if (!open || !reviewingFolder || readingDocs.length === 0) return;
    setReviewTime(Date.now());
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setReviewTime(Date.now());
      void poll();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [open, reviewingFolder, readingDocs.length, poll]);

  // Review replaces a long upload form. Don't land at Save with the
  // first booking and its warnings hidden beneath the sticky header.
  const reviewStart = useRef<HTMLDivElement>(null);
  const reviewTop = useRef<HTMLElement>(null);
  const reviewEnd = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const start = reviewStart.current;
    if (!open || !start) return;
    start.closest(".sheet-panel")?.scrollTo(0, 0);
    start.focus({ preventScroll: true });
  }, [open, manualItems]);

  if (!open) return null;

  const locked = busy || !!retryingDocId || !!leavingDocId;
  // Keep original source indexes for persistence and observations. All planning,
  // warnings, suggestions and bulk actions see only the remaining rows.
  const drafts = allDrafts.filter(e => !ignored.has(e.key));
  const ignoredCount = allDrafts.length - drafts.length;
  const activeIndex = new Map(drafts.map((e, i) => [e.key, i]));
  const sourceIndex = new Map(allDrafts.map((e, i) => [e.key, i]));
  const toggleIgnored = (key: string) => {
    setIgnored(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const sourceYears = new Map(docs.map(doc => [doc.id, stayYearFromFilename(doc.name)]));
  const outdated = ({ item, docId }: ReviewEntry) =>
    (sourceYears.get(docId) && bookingDates(item).some(day =>
      Math.abs(Number(day.slice(0, 4)) - sourceYears.get(docId)!) > 1)) ||
    /\b(?:outdated|superseded|old (?:itinerary|version)|original (?:itinerary|plan)|previous (?:itinerary|version))\b/i
      .test(docs.find(d => d.id === docId)?.name.replace(/[_-]/g, " ") ?? "") ||
    /\b(?:cancelled|canceled|superseded|outdated|replaced by)\b/i.test(item.title + " " + item.notes);
  const ignoredSources = new Set(allDrafts.filter(e => ignored.has(e.key)).map(e => e.docId));
  const attachable = ignoredSources.size ? waitingDocuments.filter(doc => !ignoredSources.has(doc.id)) : waitingDocuments;
  const attachmentOptions = drafts.map(({ docId, item }) =>
    reviewAttachment(docs.find(d => d.id === docId), item.attachmentDocumentId, attachable));
  const outsideDrafts = outOfTrip(drafts.map(e => e.item), bootstrap?.trip);
  const exclude = new Set(drafts.filter((entry, i) => {
    const doc = docs.find(d => d.id === entry.docId);
    return !doc || doc.isDuplicate || doc.extractionStatus === "failed" || attachmentOptions[i]!.unavailable ||
      readingDocs.includes(doc) || unfinished(doc.sectionProgress) || doc.sectionProgress?.uncertain ||
      (!reviewingFolder && (manualTruncated || unfinished(manualProgress))) ||
      outsideDrafts[i] || outdated(entry) || manualDates[entry.key] === "checkoutCleared";
  }).map(e => e.key));
  const suggestions = bootstrap ? suggestedCheckouts(bootstrap, drafts, exclude, omitted) : new Map<string, CheckoutSuggestion>();
  const activeEntries = drafts.map(entry => {
    const suggested = suggestions.get(entry.key);
    return suggested ? { ...entry, item: { ...entry.item, checkOut: suggested.date } } : entry;
  });
  const activeItems = activeEntries.map(entry => entry.item);
  const distant = outOfTrip(activeItems, bootstrap?.trip);
  const mismatched = activeItems.map(item => differentPassenger(item, bootstrap?.members ?? []));
  const recoverable = activeEntries.filter(({ key, item, docId }) =>
    !edits[key] && legacyHotel(item, docs.find(d => d.id === docId)));
  const recoverableKeys = new Set(recoverable.map(e => e.key));
  const dateRows = activeEntries.filter(({ item }) => item.kind === "hotel" && item.stayRange);
  const ranges = dateRows.filter(({ item, key }) => !manualDates[key] && (item.yearRequired || appliedYears[key]));
  const years = new Set(ranges.map(e => appliedYears[e.key]));
  const applied = years.size === 1 ? appliedYears[ranges[0]!.key] : undefined;
  const needsDates = (item: ImportItem) => item.kind === "hotel" &&
    (item.yearRequired || ((item.stayRange || item.proposedStay) && !validStayDates(item)));
  const applyYear = (year: number) => {
    const all = applyReviewYear(dateRows, year);
    if (!ranges.every(e => all[e.key])) return false;
    const updates = Object.fromEntries(ranges.map(e => [e.key, all[e.key]!]));
    setEdits(current => ({ ...current, ...updates }));
    setAppliedYears(current => ({ ...current, ...Object.fromEntries(ranges.map(e => [e.key, year])) }));
    return true;
  };
  const wrongFlight = new Set(activeEntries.filter((_, i) => mismatched[i]).map(e => e.key));
  const priority = (entry: ReviewEntry) => evidence(entry) - (wrongFlight.has(entry.key) ? 48 : 0) +
    (pickedByKey[entry.key] ? 256 : 0) - (outdated(entry) ? 128 : 0) - (docs.find(d => d.id === entry.docId)?.isDuplicate ? 128 : 0);
  const warnings = bootstrap ? reviewWarnings(bootstrap, [...activeEntries].sort((a,b) => priority(b) - priority(a))) : new Map<string, string[]>();
  distant.forEach((far, i) => {
    if (!far) return;
    const key = activeEntries[i]!.key;
    warnings.set(key, [...(warnings.get(key) ?? []), "Outside the trip dates. Check the month and year."]);
  });
  for (const entry of activeEntries) {
    if (outdated(entry)) warnings.set(entry.key, [...(warnings.get(entry.key) ?? []), "Check the year and latest booking before selecting this plan."]);
  }
  const flags = activeEntries.map(({ key, item, docId }, index) => {
    const doc = docs.find(d => d.id === docId);
    const disabled = !doc || item.participantIds?.length === 0 || !!needsDates(item) ||
      (reviewingFolder && readingDocs.includes(doc)) || attachmentOptions[index]!.unavailable;
    const check = !!doc?.isDuplicate || doc?.extractionStatus === "failed" ||
      (reviewingFolder && unfinished(doc?.sectionProgress)) || recoverableKeys.has(key) ||
      (item.kind === "hotel" && !validStayDates(item)) || !item.title.trim() ||
      warnings.has(key) || !!suggestions.get(key)?.reviewOnly;
    return { disabled, check, auto: !item.proposedStay && !item.sectionKey && doc?.extractionStatus !== "needs_attention" };
  });
  const selection = reviewSelection(activeEntries, pickedByKey, flags);
  const { pickedArray } = selection;
  const recommended = recommendedPicks(activeEntries, selection, flags, omitted);
  const readyItems = activeItems.filter((_, i) => recommended[i]);
  const inferredCount = activeEntries.filter((entry, i) => recommended[i] && suggestions.has(entry.key)).length;
  const mismatchCount = recommended.filter((yes, i) => yes && mismatched[i]).length;
  const readyKeys = new Set(activeEntries.filter((_, i) => recommended[i]).map(e => e.key));
  const held = activeEntries.filter((entry, i) => !recommended[i] &&
    !selection.copies[i]!.some(id => readyKeys.has(id)));

  // Guard the proposal itself. Neither bulk action, a stale approval nor a
  // manual checkbox should publish a partial itinerary as the trip window.
  const partial = reviewingFolder
    ? !!readingDocs.length || docs.some(doc => doc.extractionStatus === "failed")
    : unfinished(manualProgress) || manualTruncated;
  const holdDates = partial || docs.some(doc => unfinished(doc.sectionProgress) || doc.sectionProgress?.uncertain);
  function project(pickedArray: boolean[]) {
    const { stops } = importStops(activeItems, pickedArray, cities, {});

    const proposals = holdDates ? [] : Array.from(stops.values()).map((stop) => {
      const rawRange = expandedDates(stop.city, stop.dates, stop.city?.dayCount);
      const crosses = rangeCrossesAnotherCity(cities, stop.city, rawRange);
      const tooLong = rawRange && daysBetween(rawRange.startDate, rawRange.endDate) >= CITY_DAYS_MAX;
      return {
        ...stop,
        range: crosses || tooLong ? null : rawRange,
        tooLong: Boolean(tooLong),
        crosses,
      };
    }).sort((a, b) => (a.range?.startDate ?? "9999").localeCompare(b.range?.startDate ?? "9999"));

    const effectiveSelectedEntries = activeEntries.filter((_, idx) => pickedArray[idx]);
    const range = expandedDates(
      bootstrap?.trip,
      effectiveSelectedEntries.flatMap((entry) => bookingDates(entry.item)),
    );

    const outside = range && docs.some(({ sectionProgress: p }) =>
      (p?.start && range.startDate > p.start) || (p?.end && range.endDate < p.end));
    const tripDates = holdDates || outside ? null : range;
    // A traveler's corrections should invalidate only the ranges that changed.
    const signatures: Record<string, string> = Object.fromEntries(proposals
      .filter(p => !p.city || p.range)
      .map(p => [p.key, JSON.stringify([p.city?.id, p.displayName, p.range])]));
    if (tripDates) signatures.trip = JSON.stringify(tripDates);
    return { proposals, effectiveSelectedEntries, tripDates, signatures, outside };
  }
  const { proposals, effectiveSelectedEntries, tripDates, signatures, outside } = project(pickedArray);
  const shared = reviewingFolder ? [] : manualSourceDocs.filter(doc => share[doc.id]);
  const connections = bootstrap ? reviewConnections(bootstrap, effectiveSelectedEntries, activeEntries) : [];
  const excludedFlightDay = tripDates && activeItems.flatMap((item, i) =>
    item.kind === "flight" && !pickedArray[i] ? bookingDates(item) : []
  ).filter(day => day < tripDates.startDate || day > tripDates.endDate).sort()[0];
  const approvalKeys = Object.keys(signatures);
  const approvedKeys = approvalKeys.filter(key => approved[key] === signatures[key]);
  const uncheckedDateChanges = approvedKeys.length < approvalKeys.length;
  const toggleApproval = (key: string) => setApproved(current => ({
    ...current, [key]: current[key] === signatures[key] ? "" : signatures[key]!,
  }));

  const attach = async (next: FileList | File[] | null) => {
    const incoming = next ? Array.from(next) : [];
    if (incoming.length === 0) return;
    if (incoming.length + files.length > IMPORT_FILE_MAX) {
      setErr(`Review up to ${IMPORT_FILE_MAX} files at a time.`);
      return;
    }
    const version = draftVersion.current;
    setPreparing(true);
    setErr(null);
    try {
      const prepared: File[] = [];
      for (const file of incoming) {
        if (legacyOffice(file.name, file.type)) throw new Error(OFFICE_HELP);
        const mime = officeMime(file.name, file.type);
        prepared.push(mime ? new File([file], file.name, { type: mime }) :
          isPdfFile(file) ? file : await prepareReceiptPhoto(file));
      }
      if (version !== draftVersion.current) return;
      setManualSourceDocs([]);
      setFiles((current) => [...current, ...prepared]);
      const createdUrls = prepared.map((file) => {
        const url = URL.createObjectURL(isPdfFile(file) ? file.slice(0, file.size, "application/pdf") : file);
        blobUrlsRef.current.add(url);
        return url;
      });
      setPreviewUrls((current) => [...current, ...createdUrls]);
    } catch (error) {
      if (version === draftVersion.current) setErr(error instanceof Error ? error.message : "Could not read that file.");
    } finally {
      if (version === draftVersion.current) setPreparing(false);
    }
  };

  const onPaste = (event: ClipboardEvent) => {
    const images = Array.from(event.clipboardData.files).filter((entry) => entry.type.startsWith("image/"));
    if (!images.length || busy || preparing) return;
    event.preventDefault();
    void attach(images);
  };

  const attachExport = async (next: File | null) => {
    if (!next) return;
    setErr(null);
    setNote(null);
    if (!next.size) {
      setErr("That export is empty.");
      return;
    }
    const name = next.name.toLowerCase();
    const zip = name.endsWith(".zip") || next.type === "application/zip" || next.type === "application/x-zip-compressed";
    if (zip) {
      setExportFile(next);
      setText("");
      setNote("iPhone WhatsApp exports are zip files. Review will read the chat text inside.");
      return;
    }
    const version = draftVersion.current;
    setPreparing(true);
    try {
      const contents = await next.text();
      if (version !== draftVersion.current) return;
      setExportFile("chat-text");
      setText(contents);
      setNote("Review removes recognized sender labels and timestamps before analysis. Check for personal details before sending.");
    } catch {
      if (version === draftVersion.current) setErr("Could not read that WhatsApp export.");
    } finally {
      if (version === draftVersion.current) setPreparing(false);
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
      setErr("Paste a plan or add photos, PDFs, Word, Excel or a WhatsApp export.");
      return;
    }
    setBusy(true);
    setErr(null);
    const request = new AbortController();
    previewRequest.current = request;
    try {
      const form = new FormData();
      // Keep TXT in export mode even after redaction. Only send the edited text.
      if (exportFile === "chat-text") form.set("export", new Blob([text], { type: "text/plain" }), "_chat.txt");
      else if (exportFile) form.set("export", exportFile, exportFile.name);
      else form.set("text", text);
      for (const file of files) form.append("image", file, file.name);
      const res = await apiJson<{
        items: ImportItem[];
        documents?: TripFolderDocument[];
        whatsapp?: boolean;
        truncated?: boolean;
        incomplete?: boolean;
        warnings?: string[];
        sectionProgress?: SectionProgress;
      }>("/api/import", { method: "POST", body: form, signal: request.signal });
      if (request.signal.aborted) return;
      setShare({});
      setEdits({});
      setOriginal(null);
      setApproved({});
      setAppliedYears({});
      setManualDates({});
      setManualProgress(res.sectionProgress);
      setManualTruncated(!!res.truncated);
      setManualWarnings(res.warnings ?? []);
      setOmitted({});
      setSelectionEdited(false);
      setSavedKeys(new Set());
      setIgnored(new Set());
      setManualItems(res.items);
      const chooseManually = res.whatsapp || res.incomplete || res.truncated || unfinished(res.sectionProgress) || res.items.length >= IMPORT_ITEM_MAX;
      setPickedByKey(chooseManually ? Object.fromEntries(res.items.map((_, i) => [`manual:${i}`, false])) : {});
      setManualSourceDocs(res.documents ?? []);
      setNote(null);
      if (res.items.length >= IMPORT_ITEM_MAX) {
        setNote(`Review covers up to ${IMPORT_ITEM_MAX} plans. Check the originals for more.`);
      } else if (res.incomplete) {
        setNote("Some details or sources could not be verified. Compare each item with the originals and select only the plans you want to share.");
      } else if (res.whatsapp && res.truncated) {
        setNote("This chat was long, so import read the latest messages.");
      } else if (res.whatsapp) {
        setNote("Choose just the plans you want to share. Check each item for personal details.");
      } else if (res.truncated) {
        setNote("Document was long; double-check all items against the original.");
      }
    } catch (error) {
      if (!request.signal.aborted) setErr(error instanceof Error ? error.message : "Could not read that.");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  };

  const retryDoc = async (doc: TripFolderDocument) => {
    if (locked || !requireMember()) return;
    // An attachment retry may regenerate the parent email. Section retries,
    // in contrast, only insert previously missing sections.
    const resume = unfinished(doc.sectionProgress);
    const affected = new Set(waitingDocuments.filter(d => d.id === doc.id ||
      (doc.sourceInboundId && doc.sourceInboundId === d.sourceInboundId)).map(d => d.id));
    const replace = new Set(folderEntries.filter(e => affected.has(e.docId) &&
      !(resume && e.docId === doc.id && e.item.sectionKey != null)).map(e => e.key));
    if ([...replace].some(key => edits[key] || key in pickedByKey || ignored.has(key)) &&
        !window.confirm("Re-reading replaces edits and selections for this source. Continue?")) return;
    const version = draftVersion.current;
    setRetryingDocId(doc.id);
    setErr(null);
    try {
      await apiJson("/api/documents/" + encodeURIComponent(doc.id) + "/extract", {
        method: "POST",
        body: JSON.stringify({ background: true }),
      });
      if (version !== draftVersion.current) return;
      const other = ([key]: [string, unknown]) => !replace.has(key);
      setIgnored(current => new Set([...current].filter(key => !replace.has(key))));
      setEdits(current => Object.fromEntries(Object.entries(current).filter(other)));
      setPickedByKey(current => Object.fromEntries(Object.entries(current).filter(other)));
      setOmitted(current => Object.fromEntries(Object.entries(current).filter(other)));
      setAppliedYears(current => Object.fromEntries(Object.entries(current).filter(other)));
      setManualDates(current => Object.fromEntries(Object.entries(current).filter(other)));
      await refresh();
    } catch (error) {
      if (version === draftVersion.current) setErr(error instanceof Error ? error.message : "Could not re-read that document.");
    } finally {
      if (version === draftVersion.current) setRetryingDocId(null);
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

  const save = async (leaveAll = false, quick = false) => {
    // Build the payload directly from this click, before any state updates.
    const next = quick ? project(recommended) : null;
    const selected = next?.effectiveSelectedEntries ?? effectiveSelectedEntries;
    const approvals = next ? safeApprovals(next, recommended).map(([key]) => key) : approvedKeys;
    if (!requireMember()) return;
    if (saving.current || locked || (!leaveAll && !selected.length && !shared.length && !ignoredCount)) return;
    if (!reviewingFolder && !selected.length && !shared.length) {
      // An unshared local preview needs no server mutation.
      if (!activeEntries.length) { reset(); onClose(); }
      return;
    }
    if (!leaveAll && (approvals.length > 25 || selected.length > IMPORT_ITEM_MAX)) return;
    saving.current = true;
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

      const selectedItems = selected.map(({ item, docId }) => ({
        ...(differentPassenger(item, bootstrap?.members ?? []) ? scheduleOnly(item) : item),
        sourceDocumentId: docId,
      }));
      const savedDocIds = [...new Set(selectedItems.map((item) => item.sourceDocumentId).filter(Boolean))] as string[];
      const ignoredRows = reviewingFolder && ignoredCount ? docs.flatMap(doc => {
        const rows = folderEntries.filter(e => e.docId === doc.id);
        const indexes = rows.flatMap((e, i) => ignored.has(e.key) ? [i] : []);
        return indexes.length ? [{ id: doc.id, startedAt: doc.extractionStartedAt ?? null, count: rows.length, indexes }] : [];
      }) : [];
      const remainingKeys = new Set((quick ? held : activeEntries.filter(e => !selected.includes(e))).map(e => e.key));
      const keepWaiting = quick && reviewingFolder ? docs.flatMap(doc => {
        if (!savedDocIds.includes(doc.id)) return [];
        const rows = folderEntries.filter(e => e.docId === doc.id);
        const indexes = rows.flatMap((e, i) => remainingKeys.has(e.key) ? [i] : []);
        return indexes.length ? [{ id: doc.id, startedAt: doc.extractionStartedAt ?? null, count: rows.length, indexes }] : [];
      }) : [];
      const review = JSON.stringify({
        documentIds: reviewingFolder ? [...new Set([...savedDocIds, ...ignoredRows.map(row => row.id)])] : manualSourceDocs.map(doc => doc.id),
        ignoredRows: ignoredRows.length ? ignoredRows : undefined,
        waiting: reviewingFolder,
        items: selectedItems,
        approved: selectedItems.length ? approvals : [],
        keepWaiting: keepWaiting.length ? keepWaiting : undefined,
        shareOriginals: reviewingFolder ? undefined : shared.map(doc => doc.id),
      });
      const form = new FormData();
      form.set("review", review);
      for (const doc of shared) {
        const source = doc.kind === "email" ? doc.body : files[manualSourceDocs.indexOf(doc)];
        if (!source) throw new Error("Choose the original file again.");
        form.set("source:" + doc.id, source);
        if (doc.kind === "email") form.set("name:" + doc.id, doc.name);
      }
      const { changeId } = await apiJson<{ changeId: number | null }>("/api/import/save", {
        method: "POST", body: shared.length ? form : review,
      });

      const remainingWaiting = reviewingFolder
        ? waitingDocuments.filter(doc => {
          const skipped = ignoredRows.find(row => row.id === doc.id);
          if (skipped && unfinished(doc.sectionProgress)) return true;
          if (keepWaiting.some(k => k.id === doc.id)) return true;
          return !savedDocIds.includes(doc.id) && !selectedItems.some(item => item.attachmentDocumentId === doc.id)
            && (!skipped || skipped.indexes.length < skipped.count);
        }).length
        : 0;
      const manualRemainder = quick && !reviewingFolder && held.length > 0;
      const message = !selected.length && ignoredCount ? `Ignored ${ignoredCount}` : quick ? `Saved ${selected.length}` : "Saved";
      const remaining = manualRemainder ? held.length : remainingWaiting;
      toastUndo(remaining ? `${message} · ${remaining} left to review`
        : quick || (!selected.length && ignoredCount) ? message : shared.length ? "Originals kept in Documents" : "Imported", changeId);
      if (manualRemainder) {
        setSavedKeys(prev => new Set([...prev, ...allDrafts.filter(e => !remainingKeys.has(e.key)).map(e => e.key)]));
        setShare({});
        setNote("The other plans were saved. Review these now or close to discard them.");
      }
      if (!remaining) {
        reset();
        onClose();
      } else {
        setApproved({});
        setSelectionEdited(false);
        const keepEdits = <T,>(current: Record<string, T>) => Object.fromEntries(
          Object.entries(current).filter(([key]) => remainingKeys.has(key)));
        setIgnored(new Set());
        setEdits(keepEdits);
        setManualDates(keepEdits);
        setAppliedYears(keepEdits);
        setPickedByKey(keepEdits);
        setOmitted(keepEdits);
        requestAnimationFrame(() => jump(reviewTop.current));
      }
      await refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save the import.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const renderRow = (draft: ReviewEntry) => {
    const flatIdx = activeIndex.get(draft.key);
    if (flatIdx === undefined) return (
      <div key={draft.key} className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--bg)]/60 px-3 text-xs">
        <span className="min-w-0 flex-1 truncate text-[var(--ink-muted)]">Ignored · {draft.item.title || "Untitled"}</span>
        <button type="button" className="journey-action min-h-11" disabled={locked}
          aria-label={`Undo ignore ${draft.item.title || "Untitled"}`} onClick={() => toggleIgnored(draft.key)}>Undo</button>
      </div>
    );
    const entry = activeEntries[flatIdx]!;
    const { item, key } = entry;
    const isChecked = pickedArray[flatIdx];
    const copies = selection.copies[flatIdx]!;
    const issues = (warnings.get(key) ?? []).filter(issue => !copies.length || !issue.startsWith("Same service in this review")).filter(issue => !item.yearRequired || issue !== "Check both stay dates.");
    const source = docs.find(doc => doc.id === entry.docId);
    const drive = importedDrive(item);
    const { choices: attachments, unavailable } = attachmentOptions[flatIdx]!;
    const suggestion = suggestions.get(key);
    const nights = suggestion && item.checkIn ? daysBetween(item.checkIn, suggestion.date) : 0;
    const change = (value: ImportItem) => {
      if (bookingItem(item) !== bookingItem(value)) {
        const privateSource = bookingItem(item);
        value = { ...value, participantIds: undefined, reservation: undefined, targetId: undefined,
          confirmation: null, notes: privateSource ? "" : value.notes, url: privateSource ? null : value.url };
      }
      if (item.kind !== value.kind || item.checkIn !== value.checkIn || item.checkOut !== value.checkOut) {
        const typed = item.kind === value.kind && value.kind === "hotel";
        const cleared = typed && item.checkOut && !value.checkOut;
        setManualDates(current => ({ ...current, [key]: cleared ? "checkoutCleared" : typed }));
        if (value.kind === "hotel" && (value.stayRange || value.yearRequired)) value = { ...value, yearRequired: !validStayDates(value) };
        setAppliedYears(current => {
          const next = { ...current };
          delete next[key];
          return next;
        });
      }
      // An unrelated edit must not turn the suggested checkout into a fixed date.
      if (suggestion && value.kind === "hotel" && value.checkOut === suggestion.date) {
        value = { ...value, checkOut: null };
      }
      setEdits(current => ({ ...current, [key]: value }));
      if (!isChecked || item.kind !== value.kind) setPickedByKey(current => ({ ...current, [key]: false }));
    };
    return (
      <div key={key} data-review-row={flatIdx} tabIndex={-1} className="scroll-mt-24 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)]/40 p-2.5">
        <RenderObservation surface="review" id={entry.docId} kind={item.kind} index={sourceIndex.get(key)} />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={isChecked}
            disabled={locked || flags[flatIdx]!.disabled}
            onChange={(e) => {
              setSelectionEdited(true);
              const checked = e.target.checked;
              setOmitted(current => ({ ...current, ...Object.fromEntries([key, ...copies].map(id => [id, !checked])) }));
              setPickedByKey((current) => ({ ...current,
                ...(checked ? Object.fromEntries(copies.map(id => [id, false])) : {}),
                [key]: checked }));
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
              {item.kind === "idea" ? categoryLabel(item.category ?? "events") :
                item.kind === "hotel" ? "Hotel" : item.kind}
              {item.optionalPlan && " · Optional"}
            </span>
            <span className="block break-words text-sm font-bold text-[var(--ink)]">{item.title}</span>
            <span className="block text-xs text-[var(--ink-secondary)] [overflow-wrap:anywhere]">
              {drive && <span className="block">Driving directions · {drive.from} → {drive.to}</span>}
              {item.kind === "flight" || item.kind === "train" ? <>
                <span className="block">{item.fromPlace || "Origin unclear"} → {item.toPlace || "Destination unclear"}</span>
                <span className="block">{[item.departAt || (item.kind === "train" && item.checkIn) || "Departure unclear",
                  item.arriveAt || "Arrival unclear"].map(value => value.replace("T", " ").replace(/(\d\d:\d\d):00$/, "$1")).join(" → ")}</span>
                {[item.travelers, item.confirmation].filter(Boolean).join(" · ")}
              </> : <>
                <span className="block">{[item.area, item.city && !item.area?.includes(item.city) && item.city].filter(Boolean).join(" · ")}</span>
                {item.kind === "idea"
                  ? [item.checkIn || "Backlog", item.startTime].filter(Boolean).join(" · ")
                  : item.stayRange && !item.checkIn && !item.checkOut ? item.stayRange + " · Year needed"
                  : suggestion && item.checkIn && !item.checkInTime && !item.checkOutTime
                    ? `${tripDateLabel({ startDate: item.checkIn, endDate: suggestion.date })} · ${nights} ${nights === 1 ? "night" : "nights"}`
                  : [[item.checkIn || "Check-in unclear", item.checkInTime].filter(Boolean).join(" "),
                    [item.checkOut || "Checkout unclear", item.checkOutTime].filter(Boolean).join(" ")].join(" → ")}
              </>}
            </span>
          </span>
        </label>
        {suggestion && <p className={`mt-1 text-xs ${suggestion.reviewOnly ? "text-[var(--amber-ink)]" : "text-[var(--ink-secondary)]"}`}>
          {suggestion.reason}
          {suggestion.reviewOnly && " To confirm, check this stay and use Save selected."}
        </p>}
        {mismatched[flatIdx] && <p className="text-xs text-[var(--amber-ink)]">
          Passenger name doesn’t match. Only the flight schedule will be saved, without the ticket or seat.
        </p>}
        {copies.length > 0 && <p className="text-xs text-[var(--ink-secondary)]">
          Also in another file
        </p>}
        {item.kind === "train" && item.notes.match(/^\d+ passengers/) &&
          <p className="text-xs text-[var(--ink-secondary)]">{item.notes.split("\n")[0]}</p>}
        {needsDates(item) && (!item.stayRange || manualDates[key]) && <p className="mt-1 text-xs font-semibold text-[var(--amber-ink)]">
          Enter both dates below. Checkout must follow check-in.
        </p>}
        {recoverableKeys.has(key) && <button type="button" className="journey-action" disabled={locked}
          onClick={() => change(changeKind(item, "hotel"))}>Review as hotel</button>}
        {item.kind === "idea" && item.notes && !issues.includes(item.notes) &&
          <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--ink-secondary)] [overflow-wrap:anywhere]">{item.notes}</p>}
        {issues.map(issue => <p key={issue} className="mt-1 [overflow-wrap:anywhere] text-xs text-[var(--amber-ink)]">{issue}</p>)}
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
        </>}
        {unavailable && <p className="mt-2 text-xs text-[var(--amber-ink)]">
          {item.attachmentDocumentId && ignoredSources.has(item.attachmentDocumentId)
            ? "Undo Ignore on the attachment or choose Email only below."
            : "This attachment is unavailable. Choose a source, then select the item again."}
        </p>}
        {(attachments.length > 0 || unavailable) && <label className="mt-2 block text-xs font-semibold">Attach original
          <select className="mt-1 block min-h-11 w-full rounded-lg bg-[var(--surface)] px-2 text-base"
            disabled={locked} value={item.attachmentDocumentId ?? ""}
            onChange={e => change({ ...item, attachmentDocumentId: e.target.value || null })}>
            {unavailable && <option disabled value={item.attachmentDocumentId!}>Choose source</option>}
            <option value="">Email only</option>
            {attachments.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
          </select>
        </label>}
        {bootstrap && bookingItem(item) && (item.kind === "hotel" ? (
          <details className="text-xs">
            <summary className="min-h-11 cursor-pointer py-3 font-semibold [overflow-wrap:anywhere]">Who’s staying · {item.participantIds === null ? "Everyone" :
              bootstrap.members.filter(m => item.participantIds?.includes(m.id)).map(m => m.name).join(", ") || "Choose travelers"}</summary>
            <ImportTravelers item={item} trip={bootstrap} disabled={locked} onChange={change} />
          </details>
        ) : <ImportTravelers item={item} trip={bootstrap} disabled={locked} onChange={change} />)}
        <div className="relative">
          <ImportEditFields item={item} disabled={locked} onChange={value => change({ ...value, targetId: undefined })} />
          <button type="button" className="absolute right-0 top-0 min-h-11 px-1 text-xs font-semibold text-[var(--ink-secondary)]"
            disabled={locked || (reviewingFolder && !readyDocs.some(d => d.id === entry.docId))}
            aria-label={`Ignore ${item.title || "Untitled"}`} onClick={() => toggleIgnored(key)}>Ignore</button>
        </div>
        {flags[flatIdx]!.check || flags[flatIdx]!.disabled ? (
          <div className="flex flex-wrap items-center justify-end gap-x-4 text-xs">
            {selection.check.some(i => i > flatIdx) && <button type="button" className="journey-action min-h-11"
              onClick={() => checkRow(selection.check.find(i => i > flatIdx)!)}>Next to check ↓</button>}
            <button type="button" className="journey-action min-h-11" onClick={() => jump(reviewEnd.current)}>Summary ↓</button>
          </div>
        ) : null}
      </div>
    );
  };

  const dirty = ignoredCount > 0 || (manualItems && selectionEdited) || activeEntries.some(e => edits[e.key] || (reviewingFolder && e.key in pickedByKey)) ||
    Object.values(approved).some(Boolean) || shared.length;
  const discard = () => !dirty || window.confirm("Discard the edits and selections in this review?");
  const bulk = (action: "all" | "optional" | "clear") => {
    setSelectionEdited(true);
    if (action === "clear") {
      setApproved({});
      setOmitted({});
    }
    const additions = new Set(action === "optional" ? selection.optional : selection.ready);
    const picks = activeEntries.map(({ key }, i) => action !== "clear" &&
      (!!pickedArray[i] || ((action === "optional" || !omitted[key]) && additions.has(key))));
    setPickedByKey(current => ({ ...current, ...Object.fromEntries(activeEntries.map(({ key }, i) => [key, picks[i]!])) }));
    if (action !== "all") return;
    const safe = safeApprovals(project(picks), picks);
    setApproved(current => ({ ...current, ...Object.fromEntries(safe) }));
    requestAnimationFrame(() => jump(reviewEnd.current));
  };
  function safeApprovals(next: ReturnType<typeof project>, picks: boolean[]) {
    const ranges = next.proposals.flatMap(p => p.range ? [p.range] : []);
    const conflicts = new Set(next.proposals.filter(p => !p.range || p.tooLong || p.crosses ||
      [...ranges, ...cities.filter(city => city.id !== p.city?.id)].some(other =>
        other !== p.range && other.startDate && other.endDate &&
        p.range!.startDate < other.endDate && other.startDate < p.range!.endDate)).map(p => p.key));
    // An old version, a duplicate, or an unresolved conflict may have been
    // selected explicitly. Keep its date changes separate for manual review.
    // A wrong year in a legacy extraction could stretch a short trip by
    // hundreds of days. Longer ranges need an explicit choice in Summary.
    const risky = picks.some((picked, i) => picked && flags[i]!.check) ||
      (next.tripDates && daysBetween(next.tripDates.startDate, next.tripDates.endDate) >= CITY_DAYS_MAX);
    const safe = Object.entries(next.signatures).filter(([key]) => !risky &&
      approved[key] !== "" && !conflicts.has(key) && key.length <= 100);
    return safe.length <= 25 ? safe : [];
  }
  const jump = (node?: HTMLElement | null) => {
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "start" });
  };
  const checkRow = (index: number) => jump(reviewEnd.current?.closest(".sheet-panel")
    ?.querySelector<HTMLElement>('[data-review-row="' + index + '"]'));
  const unassigned = activeEntries.filter(({ item }) => item.kind === "flight" && item.participantIds?.length === 0);
  const alternatives = activeEntries.filter((_, i) => !pickedArray[i] &&
    selection.copies[i]!.some(id => effectiveSelectedEntries.some(e => e.key === id))).length;
  const duplicates = selection.check.filter(i => warnings.get(activeEntries[i]!.key)?.some(issue =>
    /duplicate|already on|same service/i.test(issue))).length;
  const overlap = alternatives > 0 && <p className="pb-1 text-xs text-[var(--ink-secondary)]">
    {alternatives} matching hotel {alternatives === 1 ? "copy" : "copies"} skipped. Booking details take priority unless you choose another copy.
  </p>;
  const reviewHeader = (
    <>
      {ranges.length > 0 && <ImportYear count={ranges.length} applied={applied} suggested={yearSuggestion(ranges)}
        onApply={applyYear} disabled={locked} />}
      {ignoredCount > 0 && <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--ink-secondary)]">
        <span role="status">{ignoredCount} ignored · Undo before saving</span>
        {!readyItems.length && reviewingFolder && <button type="button" className="journey-action min-h-11"
          disabled={locked} onClick={() => void save(false, true)}>Save ignored choices</button>}
      </div>}
      {activeEntries.length > 0 && <section ref={reviewTop} tabIndex={-1}
        className="scroll-mt-36 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span className="text-sm font-bold" aria-live="polite">{readyItems.length} ready</span>
          <button type="button" className="journey-action min-h-11" onClick={() => jump(reviewEnd.current)}>Summary ↓</button>
        </div>
        {readyItems.length > 0 && <p className="font-semibold">{summarizeDocItems(readyItems)}</p>}
        <p className="mt-1 leading-relaxed text-[var(--ink-secondary)]">
          {activeItems.some(item => item.kind === "flight") && "Flights default to you. "}
          {activeItems.some(item => item.kind !== "flight" && bookingItem(item)) && "Stays and ground travel default to everyone. "}
          {holdDates ? "Trip and city dates stay unchanged." : "Includes matching dates and cities."}
        </p>
        {inferredCount > 0 && <p className="mt-1 text-[var(--ink-secondary)]">
          {inferredCount} {inferredCount === 1 ? "checkout" : "checkouts"} inferred from your itinerary.
        </p>}
        {mismatchCount > 0 && <p className="mt-1 text-[var(--amber-ink)]">
          {mismatchCount} {mismatchCount === 1 ? "flight has" : "flights have"} a different passenger name. Only the schedule will be saved.
        </p>}
        {distant.some(Boolean) && <p className="mt-1 text-[var(--amber-ink)]">
          {distant.filter(Boolean).length} {distant.filter(Boolean).length === 1 ? "plan falls" : "plans fall"} outside the trip dates.
        </p>}
        <button type="button" className="my-2 min-h-11 w-full rounded-xl bg-[var(--tokyo)] px-2 text-sm font-bold text-black disabled:opacity-50"
          disabled={locked || !readyItems.length || readyItems.length > IMPORT_ITEM_MAX}
          onClick={() => void save(false, true)}>
          {busy ? "Saving…" : `Save recommended (${readyItems.length})`}
        </button>
        {readyItems.length > IMPORT_ITEM_MAX && <p role="alert">Select up to {IMPORT_ITEM_MAX} plans below and use Save selected.</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span>{effectiveSelectedEntries.length} selected</span>
          <button type="button" className="journey-action min-h-11" disabled={locked || !readyItems.length}
            onClick={() => bulk("all")}>Review first</button>
        </div>
        {overlap}
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <button type="button" className="min-h-11 font-semibold disabled:opacity-50"
            disabled={locked || (!effectiveSelectedEntries.length && !Object.values(omitted).some(Boolean))} onClick={() => bulk("clear")}>Clear</button>
          {selection.optional.length > 0 && <button type="button" className="journey-action min-h-11"
            disabled={locked} onClick={() => bulk("optional")}>+ {selection.optional.length} optional</button>}
          {selection.check.length > 0 && <button type="button" className="min-h-11 font-bold text-[var(--amber-ink)]"
            onClick={() => checkRow(selection.check[0]!)}>{selection.check.length} {selection.check.length === 1 ? "needs" : "need"} attention ↓</button>}
        </div>
      </section>}
      {recoverable.length > 1 && <section className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-xs">
        <p>Found date ranges in {recoverable.length} activity notes. Check the source before treating these as hotel stays.</p>
        <button type="button" disabled={locked} className="journey-action" onClick={() => {
          setEdits(current => ({ ...current, ...Object.fromEntries(recoverable.map(e => [e.key, changeKind(e.item, "hotel")])) }));
          setPickedByKey(current => ({ ...current, ...Object.fromEntries(recoverable.map(e => [e.key, false])) }));
        }}>Review {recoverable.length} as hotels</button>
      </section>}
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
    </>
  );

  const renderProposalsAndFooter = () => (
    <div ref={reviewEnd} tabIndex={-1} className="scroll-mt-32 space-y-3 pt-1">
      {activeEntries.length > 0 && <p className="text-sm font-bold">
        {effectiveSelectedEntries.length} selected · {activeEntries.length} source rows
      </p>}
      {effectiveSelectedEntries.length > 0 && <p className="text-xs">{summarizeDocItems(effectiveSelectedEntries.map(e => e.item))}</p>}
      {overlap}
      {duplicates > 0 && <p className="text-xs text-[var(--amber-ink)]">
        {duplicates} possible {duplicates === 1 ? "repeat" : "repeats"} left out. Check for separate tickets or reservations.
      </p>}
      {unassigned.length > 0 && <p className="text-xs text-[var(--amber-ink)]">
        {unassigned.length} {unassigned.length === 1 ? "flight left out until you choose a traveler" : "flights left out until you choose travelers"}.
      </p>}
      {activeEntries.length > 0 && <button type="button" className="journey-action min-h-11 mr-4"
        onClick={() => jump(reviewTop.current)}>Selections ↑</button>}
      {selection.check.length > 0 && <button type="button" className="journey-action min-h-11"
        onClick={() => checkRow(selection.check[0]!)}>Review {selection.check.length} skipped ↑</button>}
      {reviewingFolder && effectiveSelectedEntries.some(e => unfinished(docs.find(d => d.id === e.docId)?.sectionProgress)) &&
        <p className="text-xs text-[var(--amber-ink)]">Some sections are missing. Retry them before saving to keep this review together.</p>}
      {activeEntries.some(e => bookingItem(e.item)) && <p className="text-xs text-[var(--ink-secondary)]">
        The group sees schedules, participants, seats and rooms. Your booking codes, links and notes stay private until you grant access in the booking. Activity notes and links are shared.
      </p>}
      <datalist id="import-cities">{cities.map(city => <option key={city.id} value={cityLabel(cities, city)} />)}</datalist>
      {effectiveSelectedEntries.length > IMPORT_ITEM_MAX && <p role="alert" className="text-sm text-[var(--danger)]">Select up to {IMPORT_ITEM_MAX} plans per save. Review remaining documents separately.</p>}
      {activeEntries.length > 0 && !effectiveSelectedEntries.length && <p className="text-xs text-[var(--ink-secondary)]">Select an item to save it to Journey.</p>}
      {holdDates && effectiveSelectedEntries.length > 0 ?
        <p role="status" className="text-xs text-[var(--amber-ink)]">The review is incomplete or dates are uncertain. Selected plans keep their dates. Trip and city dates stay unchanged.</p>
        : outside ? <p role="status" className="text-xs text-[var(--amber-ink)]">The selected plans don’t cover the full itinerary. Trip dates stay unchanged.</p> : null}
      {approvalKeys.length > 0 && <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm font-bold">
        <span>Trip &amp; cities · optional</span>
        {approvalKeys.length > 1 && approvalKeys.length <= 25 && <button type="button" disabled={locked}
          className="journey-action min-h-11" onClick={() => setApproved(uncheckedDateChanges ? signatures : Object.fromEntries(approvalKeys.map(k => [k, ""])))}>
          {uncheckedDateChanges ? "Approve all" : "Clear approvals"}
        </button>}
      </div>}
      {uncheckedDateChanges && <p className="text-xs text-[var(--ink-secondary)]">
        Check any unchecked changes separately. Only checked dates and cities will be applied.
      </p>}
      {approvalKeys.some(key => approved[key] && approved[key] !== signatures[key]) &&
        <p role="status" className="text-xs text-[var(--amber-ink)]">Dates changed. Check the updated ranges.</p>}
      {approvedKeys.length > 25 && <p role="alert" className="text-xs">Approve up to 25 changes at once.</p>}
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
                  checked={approvedKeys.includes(proposal.key)}
                  onChange={() => toggleApproval(proposal.key)}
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
            checked={approvedKeys.includes("trip")}
            onChange={() => toggleApproval("trip")}
          />
          <span>
            {bootstrap?.trip.startDate ? "Extend" : "Set"} trip dates · {tripDateLabel(tripDates)}
          </span>
        </label>
      ) : null}

      {excludedFlightDay && <p className="text-xs text-[var(--ink-secondary)]">
        An unselected flight on {excludedFlightDay} falls outside these dates. Select the flight to include it.
      </p>}
      {uncheckedDateChanges ? (
        <p className="text-xs text-[var(--ink-muted)]">
          Journey keeps each item’s date even if you leave trip or city dates unchanged.
        </p>
      ) : null}
      {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}

      {!reviewingFolder && (
        <fieldset className="space-y-1 rounded-xl border border-[var(--border)] px-3 py-2">
          <legend className="px-1 text-sm font-bold">Keep originals privately · optional</legend>
          <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
            Only you can open these originals in Documents. They stay there if you undo the import.
          </p>
          {manualSourceDocs.map(doc => (
            <div className="flex items-center gap-2" key={doc.id}>
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={!!share[doc.id]} disabled={busy}
                  onChange={e => setShare(current => ({ ...current, [doc.id]: e.target.checked }))} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {doc.name}{doc.isDuplicate && " · Duplicate"}
                  {officeMime(doc.name, doc.mime) && <span className="block text-xs font-normal text-[var(--amber-ink)]">
                    Keeps the entire file, including hidden content.
                  </span>}
                  {doc.kind === "email" && <span className="block text-xs font-normal text-[var(--amber-ink)]">
                    Keeps the full text, including any names, messages and timestamps.
                  </span>}
                </span>
              </label>
              <button type="button" className="journey-action shrink-0" aria-label={`View original ${doc.name}`}
                onClick={e => setOriginal({ doc, opener: e.currentTarget })}>View</button>
            </div>
          ))}
        </fieldset>
      )}
      {reviewingFolder && effectiveSelectedEntries.length > 0 && <p className="text-xs text-[var(--ink-secondary)]">
        Only checked plans are saved. {ignoredCount ? "Ignored items leave review. Original documents are kept." : "Files with no selections stay waiting."}
      </p>}
      {effectiveSelectedEntries.length > 0 || shared.length > 0 || (ignoredCount > 0 && (reviewingFolder || !activeEntries.length)) ? (
        <button
          type="button"
          disabled={locked || approvedKeys.length > 25 || effectiveSelectedEntries.length > IMPORT_ITEM_MAX}
          onClick={() => void save(false)}
          className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-black disabled:opacity-50"
        >
          {busy
            ? "Saving…"
            : !effectiveSelectedEntries.length && !shared.length ? reviewingFolder ? "Save ignored choices" : "Done"
            : !effectiveSelectedEntries.length ? `Keep ${shared.length} original${shared.length === 1 ? "" : "s"}` : `Save selected (${effectiveSelectedEntries.length})`}
        </button>
      ) : null}

      {reviewingFolder ? (
        readyDocs.length > 0 ? (
          <button
            type="button"
            disabled={locked}
            onClick={() => { if (discard()) void save(true); }}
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
            if (!discard()) return;
            setShare({});
            setEdits({});
            setAppliedYears({});
            setApproved({});
            setManualSourceDocs([]);
            setManualItems(null);
            setSavedKeys(new Set());
            setIgnored(new Set());
            setPickedByKey({});
            setOmitted({});
            setErr(null);
            setNote(null);
          }}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)]"
        >
          Back to sources
        </button>
      )}
    </div>
  );

  return (
    <ModalSheet
      open
      title={reviewingFolder ? "Review documents" : manualItems ? "Review plans" : "Add documents"}
      subtitle={
        reviewingFolder
          ? "Save ready plans now or review each one below."
          : manualItems ? "Save ready plans now or review each one below."
          : "Review sends files and text to the trip assistant. Remove private details first. Originals stay private."
      }
      onClose={() => { if (discard()) onClose(); }}
      dismissible={!locked || (!reviewingFolder && manualItems === null)}
    >
      {reviewingFolder ? (
        <div className="space-y-3">
          <ReviewProgress key={folderBatch.map(d => d.id).join(",")}
            documents={folderBatch} pending={readingDocs} now={reviewTime} />
          {reviewHeader}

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
              const sourceRows = allDrafts.filter(e => e.docId === doc.id);
              const docEntries = activeEntries
                .map((entry, flatIdx) => ({ entry, flatIdx }))
                .filter(({ entry }) => entry.docId === doc.id);
              const stillMissingDates = docEntries.some(({ entry }) => needsDates(entry.item));
              const visibleWarnings = (doc.extractionWarnings ?? []).filter(message =>
                stillMissingDates || !/^(?:Confirm the year for stays|Hotel dates need review)/.test(message));
              const status = doc.extractionStatus ?? "idle";
              const isReading = processingDocument(doc);
              const stale = interruptedRead(doc, reviewTime);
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
                          ? stale ? "Reading interrupted. Retry this document." : status === "reading" ? "Reading…" : "Waiting to start"
                          : sourceRows.length && !docEntries.length ? "All items ignored" : summarizeDocItems(docEntries.map(row => row.entry.item))}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {doc.sectionProgress && <p role="status" className="mt-2 text-xs font-semibold">
                    {sectionSummary(doc.sectionProgress)}
                  </p>}
                  {(!isReading && unfinished(doc.sectionProgress)) &&
                    <p className="mt-1 text-xs text-[var(--amber-ink)]">Retry missing sections only. Edits on matching rows are kept.</p>}
                  {(status === "failed" || stale || status === "needs_attention" ||
                    (status === "ready" && !doc.sourceInboundId &&
                      (doc.mime === "application/pdf" || officeMime(doc.name, doc.mime) === WORD) &&
                      docEntries.some(({ entry }) => outdated(entry) ||
                        (entry.item.kind === "hotel" && !entry.item.stayRange && !validStayDates(entry.item)) ||
                        (!entry.item.sectionKey && /archive/i.test(doc.name)))) ||
                    (status === "ready" && officeMime(doc.name, doc.mime) === EXCEL &&
                      docEntries.some(({ entry }) => entry.item.kind === "idea" && entry.item.category === "sites"))) && (
                    <button type="button" className="journey-action" disabled={locked}
                      onClick={() => void retryDoc(doc)}>
                      {retryingDocId === doc.id ? "Starting…" : unfinished(doc.sectionProgress) ? "Retry unfinished sections" :
                        status === "failed" || stale ? "Retry this file" : "Re-read entire file"}
                    </button>
                  )}

                  {doc.isDuplicate ? (
                    <p className="mt-2 rounded-lg border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--amber-ink)]">
                      Duplicate of an existing document on this trip (unchecked by default).
                    </p>
                  ) : null}

                  {doc.extractionError ? (
                    <p className="mt-2 text-xs text-[var(--danger)]">{doc.extractionError}</p>
                  ) : null}

                  {visibleWarnings.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {visibleWarnings.map((warning, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-1.5 text-xs text-[var(--amber-ink)]"
                        >
                          {warning}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {sourceRows.length > 0 ? (
                    <div className="mt-2.5 space-y-2">
                      {sourceRows.map(renderRow)}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2">
                    <button
                      type="button"
                      disabled={isReading || locked}
                      onClick={() => {
                        if (!sourceRows.some(entry => edits[entry.key] || entry.key in pickedByKey || ignored.has(entry.key)) ||
                            window.confirm("Leave this file in Documents and discard its review edits?")) void leaveSingleDoc(doc);
                      }}
                      className="ml-auto inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
                    >
                      {leavingDocId === doc.id ? "Saving…" : "Leave in Documents"}
                    </button>
                  </div>

                  {doc.imageId || doc.kind === "email" ? (
                    <button
                      type="button"
                      className="journey-action mt-2"
                      aria-label={`View original ${doc.name}`}
                      onClick={(event) => setOriginal({ doc, opener: event.currentTarget })}
                    >
                      View original
                    </button>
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
            disabled={busy || preparing}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (exportFile && (exportFile !== "chat-text" || !e.target.value.trim())) {
                setExportFile(null);
                setNote(null);
              }
            }}
            rows={6}
            aria-label="Booking or activity text"
            placeholder="Paste a booking, day-by-day itinerary, travel notes or a group chat"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
          />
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
          <p className="text-xs text-[var(--ink-muted)]">Add bookings or plans together. Use photos of printed or handwritten pages, PDFs, Word (.docx) or Excel (.xlsx). Export older files as PDF.</p>
          {exportFile ? (
            <p className="text-xs text-[var(--ink-muted)]">
              {exportFile === "chat-text"
                ? "Review uses the edited WhatsApp text above. Clear it to start a regular import."
                : `Using ${exportFile.name}. In WhatsApp: group name, Export chat, Without media.`}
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
                    {previewUrl && file.type.startsWith("image/") ? (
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
                        disabled={busy || preparing}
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
          {busy ? <ImportProgress /> : <button
            type="submit"
            disabled={preparing}
            className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-black disabled:opacity-50"
          >
            Review
          </button>}
        </form>
      ) : (
        <div ref={reviewStart} tabIndex={-1} role="group" aria-label="Review imported plans" className="space-y-3 outline-none">
          {reviewHeader}
          {manualProgress && <p role="status" className="text-xs font-semibold">{sectionSummary(manualProgress)}</p>}
          {manualSourceDocs.map(doc => doc.sectionProgress && (manualSourceDocs.length > 1 || !manualProgress) ?
            <p key={doc.id} className="break-words text-xs">{doc.name} · {sectionSummary(doc.sectionProgress)}</p> : null)}
          {note && (savedKeys.size > 0 || !unfinished(manualProgress)) && <p className="text-xs text-[var(--ink-secondary)]">{note}</p>}
          {manualWarnings.map((warning, i) => <p key={i} className="text-xs text-[var(--amber-ink)]">{warning}</p>)}
          {(unfinished(manualProgress) || manualSourceDocs.some(doc => unfinished(doc.sectionProgress))) &&
            <p className="text-xs text-[var(--amber-ink)]">For missing sections, upload or paste just those parts separately.</p>}
          <ImportConnections groups={connections} docs={docs} />
          {allDrafts.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">Nothing clear enough to import.</p>
          ) : (
            allDrafts.map(renderRow)
          )}
          {renderProposalsAndFooter()}
        </div>
      )}
      {original ? (
        <DocumentViewer
          documents={[
            original.doc.imageId || original.doc.kind === "email"
              ? folderDocToViewable(original.doc)
              : { ...original.doc, url: previewUrls[manualSourceDocs.indexOf(original.doc)] ?? null },
          ]}
          initialIndex={0}
          opener={original.opener}
          onClose={() => setOriginal(null)}
        />
      ) : null}
    </ModalSheet>
  );
}
