"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { formatStationNumber, getCityTheme } from "./city-theme";
import { tokenizeTextWithUrls } from "./safe-url";

export function NipponLogoBadge({ size = 36 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 flex-col items-center justify-center rounded-full bg-white text-[#16181D] select-none"
      style={{
        width: size,
        height: size,
        border: `${Math.max(3, Math.round(size * 0.11))}px solid #E4432D`,
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      <span
        className="font-extrabold tracking-tight"
        style={{ fontSize: Math.round(size * 0.27) }}
      >
        NV
      </span>
      <span
        className="font-black tabular-nums"
        style={{ fontSize: Math.round(size * 0.3), marginTop: -1 }}
      >
        03
      </span>
    </span>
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
      className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center sm:p-4"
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
        className="sheet-panel max-h-[min(96dvh,calc(100dvh-env(safe-area-inset-top,0px)-8px))] w-full max-w-xl overflow-y-auto rounded-t-3xl border-t border-[var(--border)] bg-[var(--bg)] shadow-2xl focus:outline-none sm:rounded-3xl sm:border safe-bottom"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)]/95 px-5 py-3.5 backdrop-blur-md">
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
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)] active:scale-95"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          ) : null}
        </div>
        <div className="px-5 py-4 pb-6">{children}</div>
      </div>
    </div>
  );
}
