"use client";

import { useEffect, useState } from "react";
import { safeHttpUrl } from "./safe-url";

export type TaxiTarget = {
  name: string;
  subtitle?: string;
  address?: string;
  notes?: string;
  mapUrl?: string | null;
};

export function TaxiCardSheet({
  open,
  target,
  onClose,
}: {
  open: boolean;
  target: TaxiTarget | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [open, target?.name]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || !target) return null;

  const copyText = [target.name, target.address, target.subtitle].filter(Boolean).join("\n");
  const mapsHref =
    safeHttpUrl(target.mapUrl) ??
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      [target.name, target.address, target.subtitle].filter(Boolean).join(" "),
    )}`;

  const handleCopy = () => {
    void navigator.clipboard
      ?.writeText(copyText)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Taxi card for ${target.name}`}
      className="sheet-backdrop fixed inset-0 z-[60] flex flex-col justify-between bg-[var(--bg)] text-[var(--ink)]"
      style={{
        paddingTop: "max(16px, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(18px, env(safe-area-inset-bottom, 0px))",
        paddingLeft: "max(20px, env(safe-area-inset-left, 0px))",
        paddingRight: "max(20px, env(safe-area-inset-right, 0px))",
      }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-[var(--tokyo)]/35 bg-[var(--tokyo)]/12 px-3.5 py-1.5 text-[12px] font-bold tracking-wide text-[var(--tokyo)]">
          <span aria-hidden="true">🚕</span>
          <span>運転手さんへ • Show Taxi Driver</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close taxi card"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] active:scale-95"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {/* Center Oversized Destination Card (great in portrait or landscape!) */}
      <div className="my-auto flex flex-col items-center justify-center py-6 text-center">
        <div className="w-full max-w-2xl rounded-[28px] border border-[var(--border-strong)] bg-[var(--surface)] px-6 py-8 shadow-xl sm:px-10 sm:py-12">
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">
            Destination • 目的地
          </p>
          <h2 className="mt-3 break-words text-[34px] font-black leading-[1.08] tracking-tight text-[var(--ink)] sm:text-[52px]">
            {target.name}
          </h2>
          {target.address ? (
            <p className="mt-4 break-words text-[20px] font-semibold leading-snug text-[var(--ink-secondary)] sm:text-[28px]">
              {target.address}
            </p>
          ) : null}
          {target.subtitle ? (
            <p className="mt-2 text-[16px] font-medium text-[var(--ink-muted)] sm:text-[22px]">
              {target.subtitle}
            </p>
          ) : null}
          {target.notes ? (
            <p className="mt-4 line-clamp-3 text-[14px] text-[var(--ink-muted)]">
              {target.notes}
            </p>
          ) : null}

          <div className="mt-7 inline-flex flex-col items-center rounded-2xl bg-[var(--tokyo)] px-6 py-3 text-white shadow-[0_8px_24px_rgba(240,90,70,0.3)]">
            <span className="text-[22px] font-black tracking-wide sm:text-[28px]">
              ここまでお願いします
            </span>
            <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/90">
              Please take me here
            </span>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-[var(--ink-muted)]">
          Rotate phone sideways for an extra-large driver view
        </p>
      </div>

      {/* Bottom Action Bar */}
      <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[52px] flex-1 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-[15px] font-bold text-[var(--ink)] active:scale-[0.98]"
        >
          {copied ? "Copied!" : "Copy address"}
        </button>
        <a
          href={mapsHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-2xl bg-[var(--ink)] px-4 text-[15px] font-bold text-[var(--bg)] active:scale-[0.98]"
        >
          Open in Maps
        </a>
      </div>
    </div>
  );
}
