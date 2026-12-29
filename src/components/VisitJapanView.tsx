"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  VISIT_JAPAN_LIVE_URL,
  VISIT_JAPAN_WEB_URL,
  extractVisitJapanPrep,
  formatVjwDateDisplay,
  type VisitJapanPassSummary,
  type VisitJapanQrKind,
} from "@/lib/visit-japan-prep";
import { apiJson } from "./api";
import { forgetQr } from "../../public/vault.js";
import { BackButton } from "./BackButton";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { prepareReceiptPhoto } from "./photo";
import { useTrip } from "./TripProvider";

const DIRECT_UPLOAD_MAX_BYTES = 2.5 * 1024 * 1024;
const DIRECT_UPLOAD_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const HOTEL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const EMPTY_PASS: VisitJapanPassSummary = {
  hasEntryQr: false,
  hasTaxFreeQr: false,
  updatedAt: null,
};

type HotelLookupResult = {
  postalCode: string | null;
  address: string | null;
  prefecture: string | null;
  city: string | null;
  phone: string | null;
  source: "google" | "osm" | null;
};

type CachedHotelEntry = {
  savedAt: number;
  data: HotelLookupResult;
};

function hotelCacheKey(name: string, city: string, cityId: string): string {
  return `nippon-hq:vjw-hotel:${name}|${city}|${cityId}`;
}

function readCachedHotel(name: string, city: string, cityId: string): HotelLookupResult | null {
  if (typeof window === "undefined" || !name) return null;
  try {
    const raw = window.localStorage.getItem(hotelCacheKey(name, city, cityId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedHotelEntry;
    if (!parsed?.data?.source || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > HOTEL_CACHE_TTL_MS) {
      window.localStorage.removeItem(hotelCacheKey(name, city, cityId));
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedHotel(name: string, city: string, cityId: string, data: HotelLookupResult) {
  if (typeof window === "undefined" || !name || !data.source) return;
  try {
    const entry: CachedHotelEntry = { savedAt: Date.now(), data };
    window.localStorage.setItem(hotelCacheKey(name, city, cityId), JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private browsing errors silently
  }
}

function copyWithFallback(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(value)
      .then(() => true)
      .catch(() => execCommandCopy(value));
  }
  return Promise.resolve(execCommandCopy(value));
}

function execCommandCopy(value: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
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

function CopyButton({
  value,
  label,
  text,
  copied,
  onCopy,
}: {
  value: string;
  label: string;
  text?: string;
  copied?: boolean;
  onCopy: (v: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onCopy(value)}
      aria-label={`Copy ${label}`}
      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors active:scale-95 ${
        copied
          ? "border-[var(--success)]/45 bg-[var(--success-bg)] text-[var(--success)]"
          : "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--border-strong)]"
      }`}
    >
      {copied ? "Copied ✓" : text ?? "Copy"}
    </button>
  );
}

function CopyFieldRow({
  fieldKey,
  label,
  value,
  sublabel,
  hint,
  copiedKeys,
  onCopy,
  mono = false,
}: {
  fieldKey: string;
  label: string;
  value: string;
  sublabel?: string | null;
  hint?: string | null;
  copiedKeys: Record<string, boolean>;
  onCopy: (key: string, value: string) => void;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0.5">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-[var(--ink-muted)]">{label}</p>
        <p
          className={`mt-0.5 break-words text-sm font-bold text-[var(--ink)] ${
            mono ? "tabular-nums tracking-wide" : ""
          }`}
        >
          {value}
        </p>
        {sublabel ? (
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{sublabel}</p>
        ) : null}
        {hint ? (
          <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]/85">{hint}</p>
        ) : null}
      </div>
      <CopyButton
        value={value}
        label={label}
        copied={Boolean(copiedKeys[fieldKey])}
        onCopy={(v) => onCopy(fieldKey, v)}
      />
    </div>
  );
}

export function VisitJapanView({ initialPass }: { initialPass?: VisitJapanPassSummary }) {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { bootstrap } = useTrip();
  // Never render another account's previous in-memory screenshot, even for a frame.
  return <EntryPass key={JSON.stringify([tripId, bootstrap?.me?.id])} tripId={tripId} initialPass={initialPass} />;
}

function EntryPass({ tripId, initialPass }: { tripId: string; initialPass?: VisitJapanPassSummary }) {
  const { bootstrap, loading, error, refresh, showToast } = useTrip();
  const me = bootstrap?.me ?? null;
  const meId = me?.id ?? null;

  const [kind, setKind] = useState<VisitJapanQrKind>("entry");
  const [pass, setPass] = useState<VisitJapanPassSummary>(initialPass ?? EMPTY_PASS);
  const [serverSynced, setServerSynced] = useState(false);
  const [offline, setOffline] = useState(false);
  const revision = useRef(0);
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
  const [copiedKeys, setCopiedKeys] = useState<Record<string, boolean>>({});
  const [hotelLookup, setHotelLookup] = useState<HotelLookupResult | null>(null);
  const [lookingUpHotel, setLookingUpHotel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [arrivalId, setArrivalId] = useState<string>();
  const [durationEdit, setDurationEdit] = useState<{ basis: string; value: string } | null>(null);
  const prep = useMemo(
    () =>
      extractVisitJapanPrep(
        bootstrap?.flights ?? [],
        bootstrap?.stays.filter(stay => !stay.proposedStay) ?? [],
        bootstrap?.cities ?? [],
        { me: bootstrap?.me ?? null, members: bootstrap?.members ?? [], arrivalId },
      ),
    [bootstrap?.flights, bootstrap?.stays, bootstrap?.cities, bootstrap?.me, bootstrap?.members, arrivalId],
  );
  // Corrections are private to this screen and expire if the flight dates change.
  const { period } = prep;
  const basis = JSON.stringify([tripId, meId, prep.arrivalId, prep.arrivalFlight?.arrivalDate, period?.departure]);
  const edited = durationEdit?.basis === basis;
  const duration = edited ? durationEdit.value : String(prep.tripDays ?? "");
  const days = /^\d{1,3}$/.test(duration) && Number(duration) >= 1 && Number(duration) <= 180 ? Number(duration) : null;
  useEffect(() => {
    setCopiedKeys({});
    setDurationEdit(null);
  }, [basis]);

  // Reset transient per-trip UI state when switching trips.
  useEffect(() => {
    setCopiedKeys({});
    setConfirmRemove(false);
    setFullScreen(false);
    setImgFailed({ entry: false, taxfree: false });
    setHotelLookup(null);
    setServerSynced(false);
    setPass(initialPass ?? EMPTY_PASS);
  }, [tripId, initialPass]);

  // Auto-look up missing hotel postal code / address / phone once per stay (cached 7 days offline).
  const stayName = prep.firstStay?.name ?? "";
  const stayCity = prep.firstStay?.cityName ?? "";
  const stayCityId = prep.firstStay?.cityId ?? "";
  const needsHotelLookup = Boolean(
    prep.firstStay &&
      (!prep.firstStay.postalCode || !prep.firstStay.address || !prep.firstStay.phone),
  );

  useEffect(() => {
    setHotelLookup(null);
    if (!stayName || !needsHotelLookup) {
      setLookingUpHotel(false);
      return;
    }

    const cached = readCachedHotel(stayName, stayCity, stayCityId);
    if (cached) {
      setHotelLookup(cached);
      setLookingUpHotel(false);
      return;
    }

    const controller = new AbortController();
    setLookingUpHotel(true);
    const qs = new URLSearchParams({ name: stayName });
    if (stayCity) qs.set("city", stayCity);
    if (stayCityId) qs.set("cityId", stayCityId);

    apiJson<HotelLookupResult>(`/api/visit-japan/hotel-lookup?${qs.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setHotelLookup(res);
        if (res.source) {
          writeCachedHotel(stayName, stayCity, stayCityId, res);
        }
      })
      .catch(() => {
        // Non-fatal: cheat sheet still shows known trip details.
      })
      .finally(() => {
        if (!controller.signal.aborted) setLookingUpHotel(false);
      });

    return () => controller.abort();
  }, [stayName, stayCity, stayCityId, needsHotelLookup]);

  useEffect(() => {
    if (!meId) return;
    const controller = new AbortController();
    const expected = revision.current;
    const sync = async () => {
      let summary: VisitJapanPassSummary | null = null;
      try {
        summary = await apiJson<VisitJapanPassSummary>("/api/visit-japan", { signal: controller.signal });
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
      if (controller.signal.aborted || revision.current !== expected) return;
      if (summary) {
        setPass(summary);
        setServerSynced(true);
      }
    };
    void sync();
    return () => controller.abort();
  }, [tripId, meId]);

  useEffect(() => {
    if (!meId || !serverSynced) return;
    const controller = new AbortController();
    for (const k of ["entry", "taxfree"] as const) {
      if (!(k === "entry" ? pass.hasEntryQr : pass.hasTaxFreeQr)) continue;
      fetch(qrApiUrl(tripId, k, pass.updatedAt), { credentials: "same-origin", signal: controller.signal })
        .then(res => {
          if (!res.ok) throw new Error("QR unavailable");
          return res.blob();
        })
        .then(blobToDataUrl)
        .then(url => {
          if (!controller.signal.aborted) setCachedUrls(prev => ({ ...prev, [k]: url }));
        })
        .catch(() => {
          if (!controller.signal.aborted) setImgFailed(prev => ({ ...prev, [k]: true }));
        });
    }
    return () => controller.abort();
  }, [tripId, meId, serverSynced, pass.hasEntryQr, pass.hasTaxFreeQr, pass.updatedAt]);

  const updatePass = (updated: VisitJapanPassSummary) => {
    revision.current++;
    if (meId) void forgetQr(tripId).catch(() => {});
    setCachedUrls({ entry: null, taxfree: null });
    setImgFailed({ entry: false, taxfree: false });
    setOffline(false);
    setServerSynced(true);
    setPass(updated);
  };

  // Close full-screen overlay on Escape and lock body scroll while open
  useEffect(() => {
    if (!fullScreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [fullScreen]);

  const serverHasActive = kind === "entry" ? pass.hasEntryQr : pass.hasTaxFreeQr;
  const cachedActive = cachedUrls[kind];
  const hasActiveQr = serverHasActive || Boolean(cachedActive);
  const activeQrSrc = imgFailed[kind] ? null : cachedActive;

  const kindLabel = kind === "entry" ? "Immigration & Customs QR code" : "Tax-Free QR code";
  const privacyText = me?.name
    ? `Private to ${me.name} · Hidden from other trip members.`
    : "Private to you · Hidden from other trip members.";

  const airlineDisplay = (() => {
    if (!prep.arrivalFlight) return "";
    const code = prep.arrivalFlight.carrierCode?.trim() ?? "";
    const name = prep.arrivalFlight.airline.trim();
    if (code && name) {
      if (name.toUpperCase() === code.toUpperCase() || name.toUpperCase().startsWith(`${code.toUpperCase()} `)) {
        return name;
      }
      return `${code} · ${name}`;
    }
    return name || code;
  })();

  const hotelPostalCode = prep.firstStay?.postalCode ?? hotelLookup?.postalCode ?? null;
  const hotelAddress = prep.firstStay?.address ?? hotelLookup?.address ?? null;
  const hotelPrefectureCity = [hotelLookup?.prefecture, hotelLookup?.city]
    .filter(Boolean)
    .join(" · ");
  const hotelPhone = prep.firstStay?.phone ?? hotelLookup?.phone ?? null;
  const showMissingStayDetailsCta = Boolean(
    prep.firstStay && !lookingUpHotel && !hotelPostalCode && !hotelAddress && !hotelPhone,
  );

  const copyField = async (key: string, value: string, toastMsg = "Copied") => {
    const ok = await copyWithFallback(value);
    if (ok) {
      setCopiedKeys((prev) => ({ ...prev, [key]: true }));
      showToast(toastMsg);
    } else {
      showToast("Could not copy", { tone: "error" });
    }
  };

  const copyAllSummary = () => {
    const lines: string[] = [];
    if (prep.arrivalFlight) {
      if (prep.arrivalFlight.arrivalDate) {
        lines.push(
          `Arrival date: ${prep.arrivalFlight.arrivalDateDisplay ?? prep.arrivalFlight.arrivalDate} (${prep.arrivalFlight.arrivalDate})`,
        );
      }
      if (airlineDisplay) lines.push(`Airline: ${airlineDisplay}`);
      if (prep.arrivalFlight.flightNumberDigits) {
        lines.push(`Flight number: ${prep.arrivalFlight.flightNumberDigits}`);
      }
      if (prep.arrivalFlight.embarkationPoint) {
        lines.push(`Point of embarkation: ${prep.arrivalFlight.embarkationPoint}`);
      }
    }
    if (days) lines.push(`Period of stay: ${days} ${days === 1 ? "day" : "days"}`);
    if (prep.firstStay) {
      if (hotelPostalCode) lines.push(`Postal code: ${hotelPostalCode}`);
      if (hotelPrefectureCity) lines.push(`Prefecture / City: ${hotelPrefectureCity}`);
      if (hotelAddress) lines.push(`Address: ${hotelAddress}`);
      lines.push(`Hotel: ${prep.firstStay.nameUpper}`);
      if (hotelPhone) lines.push(`Phone: ${hotelPhone}`);
    }
    if (lines.length === 0) return;
    void copyField("all", lines.join("\n"), "Copied all details");
  };

  const hasAnyCheatSheetData = Boolean(prep.arrivalFlight || prep.firstStay || days);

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
      updatePass(updated);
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
      updatePass(updated);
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

  return (
    <main className="flex-1 safe-x pt-4 pb-12">
      <div className="flex min-w-0 items-center gap-3">
        <BackButton href={`/trips/${tripId}/`} label="Trip" />
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--ink)]">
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
                    <span className="min-w-0 text-center text-balance">{tab.label}</span>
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
                  disabled={!activeQrSrc}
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
                      {imgFailed[kind] ? "QR unavailable. Reconnect and reopen Entry." : "Loading QR…"}
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!activeQrSrc}
                  onClick={() => setFullScreen(true)}
                  className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--tokyo)] px-4 text-sm font-bold text-black transition-opacity active:opacity-90"
                >
                  <QrSvgIcon className="h-4 w-4" />
                  <span>Show full screen</span>
                </button>

                <a className="journey-action" href={`/offline.html?trip=${encodeURIComponent(tripId)}`}>
                  Prepare encrypted offline QR · 24 hours
                </a>
                <div className="mt-2.5 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={uploading || removing}
                    onClick={triggerUpload}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
                  >
                    {uploading ? "Saving…" : "Replace"}
                  </button>
                  <button
                    type="button"
                    disabled={uploading || removing}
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
                  Upload a screenshot from Visit Japan Web for quick access in this trip.
                </p>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={triggerUpload}
                  className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[var(--tokyo)] px-5 text-sm font-bold text-black transition-opacity active:opacity-90 disabled:opacity-60"
                >
                  {uploading ? "Saving…" : "Save QR screenshot"}
                </button>
              </div>
            )}

            <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {offline && "Couldn’t verify your latest QR. "}
              Online view only. Keep your original screenshot as a backup.
            </p>
            <p className="mt-2 text-center text-xs font-medium text-[var(--ink-muted)]">
              {privacyText}
            </p>
          </section>

          {/* Official Portal Card */}
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <a
              href={VISIT_JAPAN_LIVE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--surface)] active:scale-[0.99]"
            >
              <span>Open Visit Japan Web</span>
              <span aria-hidden="true">↗</span>
            </a>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Web-only (Japan Digital Agency) — there is no official App Store app. Save a screenshot
              of your unified QR code before you travel.{" "}
              <a
                href={VISIT_JAPAN_WEB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--osaka)] underline-offset-2 hover:underline"
              >
                Official guide ↗
              </a>
            </p>
          </section>

          {/* Your Trip Cheat Sheet (ordered to match Visit Japan Web screens) */}
          <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold tracking-tight text-[var(--ink)]">
                  Your trip cheat sheet
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  Fields match Visit Japan Web in order. Copied items stay checked as you swipe back.
                </p>
              </div>
              {hasAnyCheatSheetData ? (
                <CopyButton
                  value="all"
                  label="all details"
                  text="Copy all"
                  copied={Boolean(copiedKeys.all)}
                  onCopy={() => copyAllSummary()}
                />
              ) : null}
            </div>

            <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]/60 p-3">
              {prep.arrivals.length > 1 && (
                <label className="mb-3 block text-xs font-semibold text-[var(--ink)]">
                  Japan arrival
                  <select
                    className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-base"
                    value={prep.arrivalId ?? ""}
                    onChange={e => setArrivalId(e.target.value)}
                  >
                    {prep.arrivals.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
              )}
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Stay in Japan</p>
              {period && (
                <>
                  <p className="mt-1 text-sm font-bold text-[var(--ink)]">
                    {formatVjwDateDisplay(period.arrival)} – {formatVjwDateDisplay(period.departure)}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {period.nights} {period.nights === 1 ? "night" : "nights"} · {period.calendarDays} {period.calendarDays === 1 ? "calendar date" : "calendar dates"} · JST
                  </p>
                </>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="flex min-h-11 flex-1 items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                  Days to copy
                  <input
                    inputMode="numeric" value={duration} placeholder="—"
                    aria-describedby="stay-basis" aria-invalid={edited && !days}
                    className="h-11 w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-center text-base tabular-nums"
                    onChange={e => {
                      setDurationEdit({ basis, value: e.target.value });
                      setCopiedKeys(prev => ({ ...prev, all: false, duration: false }));
                    }}
                  />
                </label>
                {days && <CopyButton value={String(days)} label="period of stay" copied={copiedKeys.duration}
                  onCopy={value => void copyField("duration", value)} />}
              </div>
              <p id="stay-basis" className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {edited && !days ? "Enter 1–180 whole days. This field won’t be copied until valid."
                  : edited ? "Your edit applies to this cheat sheet until you leave."
                  : !period ? "Check your international arrival and departure dates or enter the days here."
                  : !period.nights ? "Same-day visit. Check whether you’re entering Japan or only connecting."
                  : !days ? "For a longer stay, check the years and months fields on Visit Japan Web."
                  : "Suggested count starts the day after arrival and includes departure. Adjust if needed."}
              </p>
              {edited && (
                <button type="button" className="min-h-11 text-xs font-bold text-[var(--tokyo)]"
                  onClick={() => {
                    setDurationEdit(null);
                    setCopiedKeys(prev => ({ ...prev, all: false, duration: false }));
                  }}>Reset days</button>
              )}
            </div>

            <div className="mt-3 space-y-2.5">
              {/* Arrival Flight */}
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]/60 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                  Arrival flight
                </p>
                {prep.arrivalFlight ? (
                  <div className="mt-1 divide-y divide-[var(--border)]">
                    {prep.arrivalFlight.arrivalDate ? (
                      <CopyFieldRow
                        fieldKey="arrival-date"
                        label="Planned arrival date"
                        value={prep.arrivalFlight.arrivalDateDisplay ?? prep.arrivalFlight.arrivalDate}
                        sublabel={
                          prep.arrivalFlight.arrivalDateDisplay
                            ? prep.arrivalFlight.arrivalDate
                            : null
                        }
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                      />
                    ) : null}
                    {airlineDisplay ? (
                      <CopyFieldRow
                        fieldKey="airline"
                        label="Airline"
                        value={airlineDisplay}
                        hint={
                          prep.arrivalFlight.isCodeshare
                            ? "Codeshare — VJW asks for the main operating airline & flight number"
                            : null
                        }
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                      />
                    ) : null}
                    {prep.arrivalFlight.flightNumberDigits ? (
                      <CopyFieldRow
                        fieldKey="flight-number"
                        label="Flight number (numbers only)"
                        value={prep.arrivalFlight.flightNumberDigits}
                        sublabel={[prep.arrivalFlight.airline, prep.arrivalFlight.flightNumber]
                          .filter(Boolean)
                          .join(" ")}
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                        mono
                      />
                    ) : null}
                    {prep.arrivalFlight.embarkationPoint ? (
                      <CopyFieldRow
                        fieldKey="embarkation"
                        label="Point of embarkation"
                        value={prep.arrivalFlight.embarkationPoint}
                        sublabel={
                          prep.arrivalFlight.embarkationCode
                            ? `${prep.arrivalFlight.embarkationCode} · ${prep.arrivalFlight.route}`
                            : prep.arrivalFlight.route
                        }
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                      />
                    ) : null}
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
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                    First stay
                  </p>
                  {lookingUpHotel ? (
                    <p className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                      Looking up postal code &amp; phone…
                    </p>
                  ) : null}
                </div>
                {prep.firstStay ? (
                  <div className="mt-1 divide-y divide-[var(--border)]">
                    {hotelPostalCode ? (
                      <CopyFieldRow
                        fieldKey="postal-code"
                        label="Postal code (hyphen not required)"
                        value={hotelPostalCode}
                        hint="Paste then tap 'Enter automatically using postal code'"
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                        mono
                      />
                    ) : null}
                    {hotelAddress ? (
                      <CopyFieldRow
                        fieldKey="hotel-address"
                        label="Address"
                        value={hotelAddress}
                        sublabel={
                          hotelPrefectureCity
                            ? `${hotelPrefectureCity} (auto-filled by postal code)`
                            : null
                        }
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                      />
                    ) : null}
                    <CopyFieldRow
                      fieldKey="hotel-name"
                      label="Hotel name, place of stay"
                      value={prep.firstStay.nameUpper}
                      sublabel={[prep.firstStay.cityName, prep.firstStay.checkIn]
                        .filter(Boolean)
                        .join(" · ")}
                      copiedKeys={copiedKeys}
                      onCopy={(k, v) => void copyField(k, v)}
                    />
                    {hotelPhone ? (
                      <CopyFieldRow
                        fieldKey="hotel-phone"
                        label="Contact phone number (hyphen not required)"
                        value={hotelPhone}
                        copiedKeys={copiedKeys}
                        onCopy={(k, v) => void copyField(k, v)}
                        mono
                      />
                    ) : null}
                    {showMissingStayDetailsCta ? (
                      <div className="pt-2.5">
                        <Link
                          href={`/trips/${tripId}/stays`}
                          className="inline-flex min-h-[36px] items-center text-xs font-semibold text-[var(--tokyo)] hover:underline"
                        >
                          Couldn&apos;t auto-fill address — add it on Stays →
                        </Link>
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
                  Save a screenshot on your phone before arrival.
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
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-white px-5 pt-[max(2rem,var(--app-safe-top))] pb-[max(2rem,var(--app-safe-bottom))] text-black"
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
              onError={() => setImgFailed((prev) => ({ ...prev, [kind]: true }))}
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
