"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { formatStationNumber, getCityTheme } from "./city-theme";
import { tokenizeTextWithUrls } from "./safe-url";

/**
 * Timeless Nippon HQ crest: vermilion hanko/station seal ring with a crisp
 * vermilion Torii gate cleanly separated over minimalist Mt. Fuji.
 * Scales cleanly from 28px to 72px+ without any version number.
 */
export function NipponLogoBadge({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 select-none drop-shadow-xs"
      aria-hidden="true"
    >
      {/* White station seal base + vermilion outer ring */}
      <circle cx="24" cy="24" r="21" fill="#FFFFFF" stroke="var(--tokyo)" strokeWidth="4.2" />

      {/* Minimal charcoal Mt. Fuji clipped smoothly inside lower arc */}
      <path
        d="M8.8 34.4C13.6 30.8 18.2 26.2 20.9 22.2H27.1C29.8 26.2 34.4 30.8 39.2 34.4C35.9 39.3 30.3 42.3 24 42.3C17.7 42.3 12.1 39.3 8.8 34.4Z"
        fill="#18181B"
      />
      {/* Clean simple snowcap triangle */}
      <path
        d="M20.9 22.2H27.1L29.6 25.9L26.8 24.8L24 26.3L21.2 24.8L18.4 25.9L20.9 22.2Z"
        fill="#FFFFFF"
      />

      {/* White knockout halo behind Torii so pillars stay razor-sharp over Fuji */}
      <path d="M13 13.8C17.9 15.6 30.1 15.6 35 13.8" stroke="#FFFFFF" strokeWidth="5.4" strokeLinecap="round" />
      <path d="M15.8 18.6H32.2" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M18.6 15.4V34.2M29.4 15.4V34.2" stroke="#FFFFFF" strokeWidth="4.6" strokeLinecap="round" />

      {/* Iconic vermilion Torii gate */}
      <path d="M13.2 13.8C18 15.6 30 15.6 34.8 13.8" stroke="var(--tokyo)" strokeWidth="3.1" strokeLinecap="round" />
      <path d="M16 18.6H32" stroke="var(--tokyo)" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M18.6 15.2V34M29.4 15.2V34" stroke="var(--tokyo)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M24 15.2V18.6" stroke="var(--tokyo)" strokeWidth="2.1" strokeLinecap="round" />
      {/* Subtle dark kasagi cap line */}
      <path d="M13.2 13C18 14.8 30 14.8 34.8 13" stroke="#18181B" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export function DayStationBadge({
  dayNumber,
  cityCode,
  colorVar,
  size = 38,
}: {
  dayNumber: number;
  cityCode: string;
  colorVar: string;
  size?: number;
}) {
  return (
    <span
      className="inline-flex shrink-0 flex-col items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[var(--ink)] shadow-xs select-none"
      style={{
        width: size,
        height: size,
        border: `3px solid ${colorVar}`,
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      <span className="text-[8px] font-bold tracking-wider" style={{ color: colorVar }}>
        {cityCode}
      </span>
      <span className="text-[13px] font-extrabold tabular-nums">
        {formatStationNumber(dayNumber)}
      </span>
    </span>
  );
}

export function CityLineMark({ name, size = 22 }: { name: string; size?: number }) {
  const theme = getCityTheme(name);
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] font-extrabold select-none"
      style={{
        width: size,
        height: size,
        border: `2px solid ${theme.cssVar}`,
        color: theme.cssVar,
        fontSize: Math.max(8, Math.round(size * 0.38)),
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {theme.code}
    </span>
  );
}

export function SafeLinkedText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const segments = tokenizeTextWithUrls(text);
  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.type === "link" ? (
          <a
            key={i}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[var(--border-strong)] underline-offset-2 text-[var(--osaka)] break-all"
          >
            {seg.value}
          </a>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </span>
  );
}

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function ModalSheet({
  open,
  title,
  subtitle,
  icon,
  onClose,
  dismissible = true,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose?: () => void;
  dismissible?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Move initial focus inside the sheet without stealing focus from an already-focused child.
    const focusTimer = window.setTimeout(() => {
      const container = dialogRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const firstInput = Array.from(focusables).find(
        (el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT",
      );
      (firstInput ?? focusables[0] ?? container).focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      const container = dialogRef.current;
      if (!container) return;

      if (e.key === "Escape" && dismissible && onCloseRef.current) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab") {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !container.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = prevOverflow;
      const target = previousFocusRef.current;
      if (target && target.isConnected) {
        target.focus();
      }
    };
  }, [open, dismissible]);

  if (!open) return null;

  return (
    <div
      className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (dismissible && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="sheet-panel max-h-[min(94dvh,calc(100dvh-env(safe-area-inset-top,0px)-12px))] w-full max-w-lg overflow-y-auto rounded-t-[28px] border-t border-white/[0.1] bg-[#141414] shadow-2xl focus:outline-none sm:rounded-[28px] sm:border"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="sticky top-0 z-10 rounded-t-[28px] border-b border-white/[0.08] bg-[#141414]/95 backdrop-blur-md">
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-white/20" />
          </div>
          <div className="flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {icon ? <span className="inline-flex shrink-0">{icon}</span> : null}
              <div className="min-w-0">
                <h2 id={titleId} className="truncate text-lg font-bold tracking-tight text-[var(--ink)]">
                  {title}
                </h2>
                {subtitle ? (
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{subtitle}</p>
                ) : null}
              </div>
            </div>
            {dismissible && onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[var(--ink)] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            ) : null}
          </div>
        </div>
        <div className="px-5 py-4 pb-6">{children}</div>
      </div>
    </div>
  );
}
