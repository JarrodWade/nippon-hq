"use client";

import { enterModal } from "./modal-stack";
import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import { formatStationNumber, getCityTheme } from "./city-theme";
import { tokenizeTextWithUrls } from "./safe-url";

/**
 * Timeless Nippon HQ crest: vermilion hanko/station seal ring with a minimal
 * black cat perched atop a vermilion Torii gate over minimalist Mt. Fuji.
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
        d="M9.2 35C13.8 31.6 18.4 27.6 21 24.1H27C29.6 27.6 34.2 31.6 38.8 35C35.5 39.6 30.1 42.3 24 42.3C17.9 42.3 12.5 39.6 9.2 35Z"
        fill="#18181B"
      />
      {/* Clean simple snowcap */}
      <path
        d="M21 24.1H27L29.3 27.3L26.6 26.3L24 27.7L21.4 26.3L18.7 27.3L21 24.1Z"
        fill="#FFFFFF"
      />

      {/* White knockout halo behind Torii so pillars stay razor-sharp over Fuji */}
      <path d="M12.8 17.6C17.8 19.3 30.2 19.3 35.2 17.6" stroke="#FFFFFF" strokeWidth="5.2" strokeLinecap="round" />
      <path d="M15.8 22.1H32.2" stroke="#FFFFFF" strokeWidth="4.1" strokeLinecap="round" />
      <path d="M18.6 19V35.2M29.4 19V35.2" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />

      {/* Iconic vermilion Torii gate */}
      <path d="M13 17.6C17.9 19.3 30.1 19.3 35 17.6" stroke="var(--tokyo)" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 22.1H32" stroke="var(--tokyo)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M18.6 18.8V35M29.4 18.8V35" stroke="var(--tokyo)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M24 18.8V22.1" stroke="var(--tokyo)" strokeWidth="2" strokeLinecap="round" />
      {/* Subtle dark kasagi cap line */}
      <path d="M13 16.8C17.9 18.5 30.1 18.5 35 16.8" stroke="#18181B" strokeWidth="1.1" strokeLinecap="round" />

      {/* Apple-minimalist black cat perched on top center of the Torii beam */}
      <path
        d="M26.9 17.1C29.4 16.8 30.5 15.1 29.6 13.7"
        stroke="#18181B"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      {/* Sitting body resting cleanly on kasagi */}
      <path
        d="M20.8 18.2C20.5 15.5 21.8 13.3 24 13.3C26.2 13.3 27.5 15.5 27.2 18.2H20.8Z"
        fill="#18181B"
      />
      {/* Rounded cat head */}
      <circle cx="24" cy="11.2" r="3.2" fill="#18181B" />
      {/* Crisp pointed ears */}
      <path d="M21 10.6L20.4 7.3L23.1 9Z" fill="#18181B" />
      <path d="M27 10.6L27.6 7.3L24.9 9Z" fill="#18181B" />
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
  focusPanel = false,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose?: () => void;
  dismissible?: boolean;
  focusPanel?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open || !dialogRef.current) return;
    const layer = enterModal(dialogRef.current);

    // Move initial focus inside the sheet without stealing focus from an already-focused child.
    const focusTimer = window.setTimeout(() => {
      const container = dialogRef.current;
      if (!container || !layer.isTop()) return;
      if (container.contains(document.activeElement)) return;
      if (focusPanel) { container.focus({ preventScroll: true }); return; }
      const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const firstInput = Array.from(focusables).find(
        (el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT",
      );
      (firstInput ?? focusables[0] ?? container).focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      const container = dialogRef.current;
      if (!container || !layer.isTop()) return;

      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && dismissibleRef.current && onCloseRef.current) {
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
      layer.leave();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center sm:p-4"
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
        className="sheet-panel max-h-[min(94dvh,calc(100dvh-env(safe-area-inset-top,0px)-12px))] w-full max-w-lg overflow-y-auto rounded-t-[28px] border-t border-[var(--border)] bg-[var(--sheet-bg)] shadow-2xl focus:outline-none sm:rounded-[28px] sm:border"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="sticky top-0 z-10 rounded-t-[28px] border-b border-[var(--border)] bg-[var(--sheet-bg)]/95 backdrop-blur-md">
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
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
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[var(--ink)] active:scale-95"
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
