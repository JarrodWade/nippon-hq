"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  VISIT_JAPAN_WEB_URL,
  extractVisitJapanPrep,
  type VisitJapanPassSummary,
  type VisitJapanQrKind,
} from "@/lib/visit-japan-prep";
import { apiJson } from "./api";
import { BackButton } from "./BackButton";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { prepareReceiptPhoto } from "./photo";
import { useTrip } from "./TripProvider";

const DIRECT_UPLOAD_MAX_BYTES = 2.5 * 1024 * 1024;
const DIRECT_UPLOAD_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const EMPTY_PASS: VisitJapanPassSummary = {
  hasEntryQr: false,
  hasTaxFreeQr: false,
  updatedAt: null,
};

function cacheKey(tripId: string, userId: string, kind: VisitJapanQrKind): string {
  return `nippon-hq:vjw:${tripId}:${userId}:${kind}`;
}

function readCachedQr(tripId: string, userId: string | null, kind: VisitJapanQrKind): string | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const val = window.localStorage.getItem(cacheKey(tripId, userId, kind));
    return val && val.startsWith("data:image/") ? val : null;
  } catch {
    return null;
  }
}

function writeCachedQr(tripId: string, userId: string | null, kind: VisitJapanQrKind, dataUrl: string) {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.setItem(cacheKey(tripId, userId, kind), dataUrl);
  } catch {
    // Ignore storage quota or private browsing errors silently
  }
}

function removeCachedQr(tripId: string, userId: string | null, kind: VisitJapanQrKind) {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.removeItem(cacheKey(tripId, userId, kind));
  } catch {
    // Ignore storage errors silently
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not encode image."));
    };
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(blob);
  });
}

function qrApiUrl(tripId: string, kind: VisitJapanQrKind, stamp: string | null): string {
  const qs = new URLSearchParams({ trip: tripId, kind, t: stamp ?? "0" });
  return `/api/visit-japan/qr?${qs.toString()}`;
}

function QrSvgIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3z" fill="currentColor" stroke="none" />
      <path d="M19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CopyButton({ value, label, onCopy }: { value: string; label: string; onCopy: (v: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(value)}
      aria-label={`Copy ${label}`}
      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] active:scale-95"
    >
      Copy
    </button>
  );
}

export function VisitJapanView({ initialPass }: { initialPass?: VisitJapanPassSummary }) {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { bootstrap, loading, error, refresh, showToast } = useTrip();
  const me = bootstrap?.me ?? null;
  const meId = me?.id ?? null;

  const [kind, setKind] = useState<VisitJapanQrKind>("entry");
  const [pass, setPass] = useState<VisitJapanPassSummary>(initialPass ?? EMPTY_PASS);
  const [cachedUrls, setCachedUrls] = useState<{ entry: string | null; taxfree: string | null }>({
    entry: null,
    taxfree: null,
  });
  const [imgFailed, setImgFailed] = useState<{ entry: boolean; taxfree: boolean }>({
    entry: false,
    taxfree: false,
  });
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const prep = useMemo(
    () =>
      extractVisitJapanPrep(
        bootstrap?.flights ?? [],
        bootstrap?.stays ?? [],
        bootstrap?.cities ?? [],
      ),
    [bootstrap?.flights, bootstrap?.stays, bootstrap?.cities],
  );

  // Hydrate offline cached QR data URLs when user/trip is available
  useEffect(() => {
    if (!meId) return;
    setCachedUrls({
      entry: readCachedQr(tripId, meId, "entry"),
      taxfree: readCachedQr(tripId, meId, "taxfree"),
    });
  }, [tripId, meId]);

  // Fetch server pass summary on mount
  useEffect(() => {
    let active = true;
    apiJson<VisitJapanPassSummary>("/api/visit-japan")
      .then((summary) => {
        if (!active) return;
        setPass(summary);
      })
      .catch(() => {
        // Offline or error: silently fall back to initialPass / local cache
      });
    return () => {
      active = false;
    };
  }, [tripId]);

  // Cache server QR bytes locally when online and available
  useEffect(() => {
    if (!meId) return;
    let cancelled = false;
    const kinds: VisitJapanQrKind[] = ["entry", "taxfree"];
    for (const k of kinds) {
      const hasOnServer = k === "entry" ? pass.hasEntryQr : pass.hasTaxFreeQr;
      if (!hasOnServer) continue;
      const url = qrApiUrl(tripId, k, pass.updatedAt);
      fetch(url, { credentials: "same-origin" })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => (blob ? blobToDataUrl(blob) : null))
        .then((dataUrl) => {
          if (cancelled || !dataUrl) return;
          writeCachedQr(tripId, meId, k, dataUrl);
          setCachedUrls((prev) => (prev[k] === dataUrl ? prev : { ...prev, [k]: dataUrl }));
          setImgFailed((prev) => (prev[k] ? { ...prev, [k]: false } : prev));
        })
        .catch(() => {
          // Offline: keep existing cached data URL
        });
    }
    return () => {
      cancelled = true;
    };
  }, [tripId, meId, pass.hasEntryQr, pass.hasTaxFreeQr, pass.updatedAt]);

  // Close full-screen overlay on Escape
  useEffect(() => {
    if (!fullScreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullScreen]);

  const serverHasActive = kind === "entry" ? pass.hasEntryQr : pass.hasTaxFreeQr;
  const cachedActive = cachedUrls[kind];
  const hasActiveQr = serverHasActive || Boolean(cachedActive);
  const activeQrSrc = imgFailed[kind]
    ? cachedActive
    : cachedActive ?? (serverHasActive ? qrApiUrl(tripId, kind, pass.updatedAt) : null);

  const kindLabel = kind === "entry" ? "Immigration & Customs QR code" : "Tax-Free QR code";
  const privacyText = me?.name
    ? `Private to ${me.name} · Only you can see your QR codes.`
    : "Private to you · Only you can see your QR codes.";

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      showToast("Copied");
    } catch {
      showToast("Could not copy", { tone: "error" });
    }
  };

  const triggerUpload = () => {
    setConfirmRemove(false);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;

    setUploading(true);
    setConfirmRemove(false);
    try {
      const keepDirect =
        DIRECT_UPLOAD_TYPES.has(rawFile.type) && rawFile.size <= DIRECT_UPLOAD_MAX_BYTES;
      const fileToUpload = keepDirect ? rawFile : await prepareReceiptPhoto(rawFile);

      const form = new FormData();
      form.set("kind", kind);
      form.set("file", fileToUpload);

      const updated = await apiJson<VisitJapanPassSummary>("/api/visit-japan", {
        method: "POST",
        body: form,
      });
      setPass(updated);

      try {
        const dataUrl = await blobToDataUrl(fileToUpload);
        writeCachedQr(tripId, meId, kind, dataUrl);
        setCachedUrls((prev) => ({ ...prev, [kind]: dataUrl }));
      } catch {
        // Non-fatal: server copy is saved
      }
      setImgFailed((prev) => ({ ...prev, [kind]: false }));
      showToast("QR screenshot saved");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save QR screenshot.", {
        tone: "error",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    setRemoving(true);
    try {
      const updated = await apiJson<VisitJapanPassSummary>(
        `/api/visit-japan?kind=${encodeURIComponent(kind)}`,
        { method: "DELETE" },
      );
      setPass(updated);
      removeCachedQr(tripId, meId, kind);
      setCachedUrls((prev) => ({ ...prev, [kind]: null }));
      setImgFailed((prev) => ({ ...prev, [kind]: false }));
      setConfirmRemove(false);
      setFullScreen(false);
      showToast("QR screenshot removed");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not remove QR screenshot.", {
        tone: "error",
      });
    } finally {
      setRemoving(false);
    }
  };

  const arrivalFlightText = prep.arrivalFlight
    ? [prep.arrivalFlight.airline, prep.arrivalFlight.flightNumber].filter(Boolean).join(" ")
    : "";

  return (
    <main className="flex-1 safe-x pt-4 pb-12">
      <div className="min-w-0">
        <BackButton href={`/trips/${tripId}/`} label="Trip" />
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--ink)]">
          Visit Japan Web
        </h1>
      </div>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading entry pass…" />
          <div className="h-56 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-semibold">Could not load trip details</p>
          <p className="mt-1 text-xs">{error}</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Hero QR Pass Card */}
          <section
            aria-label="Saved QR pass"
            className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div
              role="tablist"
              aria-label="QR code type"
              className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-1"
            >
              {(
                [
                  { id: "entry", label: "Immigration & Customs", hasQr: pass.hasEntryQr || Boolean(cachedUrls.entry) },
                  { id: "taxfree", label: "Tax-Free", hasQr: pass.hasTaxFreeQr || Boolean(cachedUrls.taxfree) },
                ] as const
              ).map((tab) => {
                const active = kind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setKind(tab.id);
                      setConfirmRemove(false);
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors ${
                      active
                        ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {tab.hasQr ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--rail-green)]"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              aria-label={`Upload ${kindLabel}`}
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />

            {hasActiveQr ? (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setFullScreen(true)}
                  aria-label={`Open ${kindLabel} full screen`}
                  className="mx-auto block w-full max-w-[280px] rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5 transition-transform active:scale-[0.99]"
                >
                  {activeQrSrc ? (
                    <img
                      src={activeQrSrc}
                      alt={kindLabel}
                      onError={() => setImgFailed((prev) => ({ ...prev, [kind]: true }))}
                      className="mx-auto aspect-square w-full object-contain"
                    />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center text-xs font-semibold text-black/60">
                      QR saved — tap to open
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setFullScreen(true)}
                  className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white transition-opacity active:opacity-90"
                >
                  <QrSvgIcon className="h-4 w-4" />
                  <span>Show full screen</span>
                </button>

                <div className="mt-2.5 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={triggerUpload}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
                  >
                    {uploading ? "Saving…" : "Replace"}
                  </button>
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => void handleRemove()}
                    className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      confirmRemove
                        ? "border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)]"
                        : "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--danger)]"
                    }`}
                  >
                    {removing ? "Removing…" : confirmRemove ? "Confirm remove" : "Remove"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)]/50 px-5 py-7 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]">
                  <QrSvgIcon className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                  No {kind === "entry" ? "Immigration & Customs" : "Tax-Free"} QR saved yet
                </p>
                <p className="mt-1 max-w-[280px] text-xs text-[var(--ink-muted)]">
                  Upload a screenshot from Visit Japan Web so it stays ready offline at the airport.
                </p>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={triggerUpload}
                  className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[var(--tokyo)] px-5 text-sm font-bold text-white transition-opacity active:opacity-90 disabled:opacity-60"
                >
                  {uploading ? "Saving…" : "Save QR screenshot"}
                </button>
              </div>
            )}

            <p className="mt-3.5 text-center text-[11px] font-medium text-[var(--ink-muted)]">
              {privacyText}
            </p>
          </section>

          {/* Official Portal Card */}
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <a
              href={VISIT_JAPAN_WEB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--surface)] active:scale-[0.99]"
            >
              <span>Open Visit Japan Web</span>
              <span aria-hidden="true">↗</span>
            </a>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Web-only (Japan Digital Agency) — there is no official App Store app. Save a screenshot
              of your unified QR code here for offline airport access.
            </p>
          </section>

          {/* Your Trip Cheat Sheet */}
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--ink)]">
              Your trip cheat sheet
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Copy these details straight into the Visit Japan Web form.
            </p>

            <div className="mt-3 space-y-2.5">
              {/* Arrival Flight */}
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]/60 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Arrival flight
                </p>
                {prep.arrivalFlight ? (
                  <div className="mt-1.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[var(--ink)]">
                          {arrivalFlightText}
                        </p>
                        <p className="truncate text-xs text-[var(--ink-muted)]">
                          {prep.arrivalFlight.route}
                          {prep.arrivalFlight.arrivalAirport
                            ? ` · ${prep.arrivalFlight.arrivalAirport}`
                            : ""}
                        </p>
                        {prep.arrivalFlight.arrivalDate ? (
                          <p className="mt-0.5 text-xs font-medium tabular-nums text-[var(--ink-muted)]">
                            {prep.arrivalFlight.arrivalDate}
                          </p>
                        ) : null}
                      </div>
                      <CopyButton
                        value={prep.arrivalFlight.flightNumber || arrivalFlightText}
                        label="flight number"
                        onCopy={(v) => void copyText(v)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="text-xs text-[var(--ink-muted)]">No arrival flight saved yet.</p>
                    <Link
                      href={`/trips/${tripId}/flights`}
                      className="inline-flex min-h-[36px] shrink-0 items-center text-xs font-bold text-[var(--tokyo)]"
                    >
                      Add flight →
                    </Link>
                  </div>
                )}
              </div>

              {/* First Stay */}
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]/60 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  First stay
                </p>
                {prep.firstStay ? (
                  <div className="mt-1.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--ink)]">{prep.firstStay.name}</p>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {[prep.firstStay.cityName, prep.firstStay.checkIn]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <CopyButton
                        value={prep.firstStay.name}
                        label="hotel name"
                        onCopy={(v) => void copyText(v)}
                      />
                    </div>
                    {prep.firstStay.phone ? (
                      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                        <p className="truncate text-xs font-medium tabular-nums text-[var(--ink)]">
                          {prep.firstStay.phone}
                        </p>
                        <CopyButton
                          value={prep.firstStay.phone}
                          label="hotel phone"
                          onCopy={(v) => void copyText(v)}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="text-xs text-[var(--ink-muted)]">No first stay saved yet.</p>
                    <Link
                      href={`/trips/${tripId}/stays`}
                      className="inline-flex min-h-[36px] shrink-0 items-center text-xs font-bold text-[var(--tokyo)]"
                    >
                      Add stay →
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Concise 3-Step Arrival Guide */}
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--ink)]">
              3-step arrival guide
            </h2>
            <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[11px] font-bold text-[var(--ink)]">
                  1
                </span>
                <span>
                  Open Visit Japan Web and register your passport &amp; arrival plan (copy flight +
                  hotel above).
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[11px] font-bold text-[var(--ink)]">
                  2
                </span>
                <span>Complete Immigration &amp; Customs to generate your unified QR code.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[11px] font-bold text-[var(--ink)]">
                  3
                </span>
                <span>
                  Screenshot the QR code and save it here for 1-tap offline scanning at arrival.
                </span>
              </li>
            </ol>
          </section>
        </div>
      )}

      {/* Full-Screen Scanner Overlay */}
      {fullScreen && activeQrSrc ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={kindLabel}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-white px-5 py-8 text-black"
        >
          <div className="text-center">
            <p className="text-sm font-extrabold tracking-tight">
              {kind === "entry" ? "Immigration & Customs" : "Tax-Free"}
            </p>
            <p className="mt-1 text-xs font-medium text-black/60">
              Tip: turn screen brightness up
            </p>
          </div>
          <div className="flex w-full max-w-[420px] flex-1 items-center justify-center py-4">
            <img
              src={activeQrSrc}
              alt={kindLabel}
              className="max-h-full max-w-full object-contain"
            />
          </div>
          <button
            type="button"
            onClick={() => setFullScreen(false)}
            className="inline-flex min-h-[52px] w-full max-w-[320px] items-center justify-center rounded-2xl bg-black px-6 text-base font-bold text-white active:opacity-90"
          >
            Done
          </button>
        </div>
      ) : null}
    </main>
  );
}
