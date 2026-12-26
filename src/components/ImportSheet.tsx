"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import type { City, ImportItem, TripFolderDocument } from "@/lib/contract";
import { IMPORT_FILE_MAX, activityDay, bookingDates, expandedDates, importStops } from "@/lib/import-itinerary";
import { CITY_DAYS_MAX } from "@/lib/contract";
import { tripDateLabel } from "./city-theme";
import { cityLabel } from "@/lib/city-match";
import { categoryForImportItems } from "@/lib/document-category";
import { daysBetween } from "@/lib/dates";
import { trainDateFromWhen, trainTimeFromWhen } from "@/lib/train-import";
import { apiJson } from "./api";
import { documentBadgeInfo, formatFileSize } from "./document-viewer-helpers";
import { isPdfFile, prepareReceiptPhoto } from "./photo";
import { BedIcon, FlightIcon, PinIcon, TrainIcon } from "./TripIcons";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

const IMPORT_ACCEPT = "image/*,application/pdf,.pdf";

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
  const { bootstrap, requireMember, toastUndo, refresh } = useTrip();
  const exportRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [exportFile, setExportFile] = useState<File | null>(null);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [items, setItems] = useState<ImportItem[] | null>(null);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<boolean[]>([]);
  const [sourceDocuments, setSourceDocuments] = useState<TripFolderDocument[]>([]);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const reviewingFolder = sourceDocuments.some(doc => doc.status === "waiting") || (!items && waitingDocuments.length > 0);
  const batch = waitingDocuments.slice(0, IMPORT_FILE_MAX);
  const startedFolder = useRef(false);
  const blobUrlsRef = useRef<Set<string>>(new Set());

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
    setItems(null);
    setPicked([]);
    setSourceDocuments([]);
    setBusy(false);
    setPreparing(false);
    setErr(null);
    setNote(null);
    if (exportRef.current) exportRef.current.value = "";
  };

  useEffect(() => {
    if (open) reset();
    // Reset only when the sheet opens, so a previous empty review cannot hide the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
      blobUrlsRef.current.clear();
    };
  }, []);

  const previewFolder = async () => {
    if (!requireMember() || waitingDocuments.length === 0) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      setSourceDocuments(batch);
      for (const doc of batch) form.append("documentId", doc.id);
      const res = await apiJson<{ items: ImportItem[]; documents?: TripFolderDocument[] }>("/api/import", {
        method: "POST",
        body: form,
      });
      setChoices({});
      setApproved({});
      setItems(res.items);
      setPicked(res.items.map(() => true));
      setSourceDocuments(res.documents ?? batch);
      setNote(waitingDocuments.length > batch.length
        ? `Reviewing ${batch.length} of ${waitingDocuments.length} documents. The rest will stay waiting.`
        : "Review each booking, then save it on the trip. The file stays in Documents.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not read that.");
      setItems([]);
      setPicked([]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open || !reviewingFolder) {
      startedFolder.current = false;
      return;
    }
    if (startedFolder.current) return;
    startedFolder.current = true;
    void previewFolder();
    // Preview waiting documents once when that review opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reviewingFolder]);

  if (!open) return null;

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
      setSourceDocuments([]);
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

  const preview = async (e: FormEvent) => {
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
      if (sourceDocuments.length > 0) {
        for (const doc of sourceDocuments) form.append("documentId", doc.id);
      } else {
        for (const file of files) form.append("image", file, file.name);
        if (exportFile) form.set("export", exportFile, exportFile.name);
      }
      const res = await apiJson<{ items: ImportItem[]; documents?: TripFolderDocument[]; whatsapp?: boolean; truncated?: boolean }>(
        "/api/import",
        {
          method: "POST",
          body: form,
        },
      );
      setChoices({});
      setApproved({});
      setItems(res.items);
      setPicked(res.items.map(() => true));
      setSourceDocuments(res.documents ?? []);
      void refresh();
      if (res.whatsapp && res.truncated) {
        setNote("This chat was long, so import read the latest messages.");
      } else if (res.whatsapp) {
        setNote("Read as a WhatsApp chat. Uncheck anything that is not a trip detail.");
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not read that.");
    } finally {
      setBusy(false);
    }
  };

  const { stops, missing } = importStops(items ?? [], picked, cities, choices);
  const tripDates = expandedDates(bootstrap?.trip, (items ?? []).filter((_, i) => picked[i]).flatMap(bookingDates));
  const proposals = Array.from(stops, ([key, stop]) => {
    const range = expandedDates(stop.city, stop.dates, stop.city?.dayCount);
    const tooLong = range && daysBetween(range.startDate, range.endDate) >= CITY_DAYS_MAX;
    return { key, ...stop, range: tooLong ? null : range, tooLong };
  });
  const needsCity = missing.length > 0 || proposals.some(p => !p.city && !approved[p.key]);
  const droppedActivityDates = proposals.some(({ key, city, range, indexes }) => {
    const effectiveStart = approved[key] && range ? range.startDate : city?.startDate ?? null;
    const effectiveDays = approved[key] && range
      ? daysBetween(range.startDate, range.endDate) + 1
      : city?.dayCount ?? 0;
    const effectiveCity = city
      ? { ...city, startDate: effectiveStart, dayCount: effectiveDays }
      : effectiveStart
        ? ({ id: "", name: "", startDate: effectiveStart, dayCount: effectiveDays } as City)
        : undefined;
    return indexes.some((idx) => {
      const item = items?.[idx];
      return item && item.kind === "idea" && bookingDates(item).length > 0 && activityDay(effectiveCity, item) === null;
    });
  });
  const uncheckedDateChanges =
    Boolean(tripDates && !approved.trip) ||
    proposals.some(({ key, city, range }) => Boolean(city && range && !approved[key]));

  const save = async (leaveOnly = false) => {
    if ((!leaveOnly && (!items || needsCity)) || !requireMember()) return;
    setBusy(true);
    setErr(null);
    try {
      const selected = leaveOnly ? [] : (items ?? []).flatMap((item, index) =>
        picked[index] ? [{ ...item, city: choices[index] ?? item.city }] : [],
      );
      const { changeId } = await apiJson<{ changeId: number | null }>("/api/import/save", {
        method: "POST",
        body: JSON.stringify({
          documentIds: sourceDocuments.map(doc => doc.id),
          waiting: reviewingFolder,
          items: selected,
          leaveCategory: leaveOnly ? categoryForImportItems(items ?? []) : undefined,
          approved: leaveOnly ? [] : Object.keys(approved).filter(key => approved[key]),
        }),
      });
      if (!leaveOnly) toastUndo("Imported", changeId);
      reset();
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save the import.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open
      title={reviewingFolder ? "Review documents" : "Add documents"}
      subtitle={
        reviewingFolder
          ? "Save each booking on the trip. The file stays in Documents under Stay, Flight, Train, or Activity."
          : "Paste a confirmation or WhatsApp chat, or add an export, photos, or PDFs, then review before saving. Files stay in Documents."
      }
      onClose={onClose}
    >
      {!items ? (
        reviewingFolder ? (
          <div className="space-y-3">
            <p className="text-sm text-[var(--ink-muted)]">{busy ? "Reading waiting documents..." : "Preparing review."}</p>
            {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
            {err ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(true)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)]"
              >
                Leave in Documents
              </button>
            ) : null}
          </div>
        ) : (
          <form onSubmit={(e) => void preview(e)} onPaste={onPaste} className="space-y-3">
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
              <p className="text-xs text-[var(--ink-muted)]">Using {exportFile.name}. In WhatsApp: group name, Export chat, Without media.</p>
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
                          <p className="mt-1.5 w-full truncate text-xs font-semibold text-[var(--ink)]">
                            {file.name}
                          </p>
                          {sizeLabel ? (
                            <p className="mt-0.5 text-[10px] tabular-nums text-[var(--ink-muted)]">
                              {sizeLabel}
                            </p>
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
            {bootstrap?.status.llm === "demo" ? (
              <p className="text-xs text-[var(--ink-muted)]">Paste the confirmation text. Screenshot reading needs the trip assistant.</p>
            ) : null}
            {err ? <p className="text-sm text-[var(--danger)]">{err}</p> : null}
            <button type="submit" disabled={busy || preparing} className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Reading..." : "Review"}
            </button>
          </form>
        )
      ) : (
        <div className="space-y-3">
          {items.length === 0 ? <p className="text-sm text-[var(--ink-muted)]">Nothing clear enough to import.</p> : null}
          {items.map((item, index) => (
            <div key={index} className="rounded-xl border border-[var(--border)] p-3">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={picked[index] ?? false}
                disabled={busy}
                onChange={(e) => { setApproved({}); setPicked(picked.map((value, i) => i === index ? e.target.checked : value)); }}
                className="mt-1"
              />
              <span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase text-[var(--ink-muted)]">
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
                <span className="block text-sm font-bold break-words text-[var(--ink)]">{item.title}</span>
                {item.kind === "flight" ? (
                  <span className="block text-xs text-[var(--ink-muted)]">
                    {[item.fromPlace, item.toPlace].filter(Boolean).join(" to ")}
                    {item.departAt ? ` · ${item.departAt}` : ""}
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
                    {[item.city, item.checkIn && item.checkOut ? `${item.checkIn} to ${item.checkOut}` : item.checkIn]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </span>
            </label>
            {picked[index] && (item.kind === "hotel" || item.kind === "idea") && (
              <label className="mt-2 block text-xs font-semibold">
                City {item.kind === "idea" ? "(optional)" : ""}
                <input className="mt-1 block min-h-11 w-full rounded-lg bg-[var(--bg)] px-2 text-base"
                  list="import-cities" maxLength={80} disabled={busy} placeholder="Choose or type a city"
                  value={choices[index] ?? item.city ?? ""}
                  onChange={e => { setChoices({ ...choices, [index]: e.target.value }); setApproved({}); }} />
              </label>
            )}
            </div>
          ))}
          <datalist id="import-cities">
            {cities.map(city => <option key={city.id} value={cityLabel(cities, city)} />)}
          </datalist>
          {missing.length > 0 && <p className="text-sm">Choose a city for each selected hotel or uncheck it.</p>}
          {proposals.map(({ key, city, name, range, tooLong }) => (
            <div key={key} hidden={!!city && !range && !tooLong}>
              {(!city || range) && (
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" disabled={busy} checked={approved[key] ?? false}
                    onChange={e => setApproved({ ...approved, [key]: e.target.checked })} />
                  {city ? "Update dates for" : "Add new city"} {name}{range ? " · " + tripDateLabel(range) : ""}
                </label>
              )}
              {tooLong && <p className="text-sm">This spans more than {CITY_DAYS_MAX} days. Split the visit to schedule these dates.</p>}
            </div>
          ))}
          {tripDates && (
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" disabled={busy} checked={approved.trip ?? false}
                onChange={e => setApproved({ ...approved, trip: e.target.checked })} />
              {bootstrap?.trip.startDate ? "Extend" : "Set"} trip dates · {tripDateLabel(tripDates)}
            </label>
          )}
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
          {items.length > 0 ? (
            <button type="button" disabled={busy || needsCity || !picked.some(Boolean)} onClick={() => void save()} className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Saving..." : "Save selected"}
            </button>
          ) : null}
          {reviewingFolder ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)]"
            >
              Leave in Documents
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setItems(null);
                setPicked([]);
                setErr(null);
                setNote(null);
              }}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-bold text-[var(--ink)]"
            >
              Back to the text
            </button>
          )}
        </div>
      )}
    </ModalSheet>
  );
}
