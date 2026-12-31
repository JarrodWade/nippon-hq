"use client";

import { enterModal } from "./modal-stack";
import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import { formatStationNumber, getCityTheme } from "./city-theme";
import { tokenizeTextWithUrls } from "./safe-url";

/** Sunrise crest used from the 28px trip header to the 68px station gate. */
export function NipponLogoBadge({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 144 144"
      fill="none"
      className="shrink-0 select-none drop-shadow-xs"
      aria-hidden="true"
    >
      <circle cx="72" cy="72" r="70" fill="#ef4834" />
      <circle cx="72" cy="72" r="60.5" fill="#fff8e9" />
      <circle cx="96" cy="43" r="17" fill="#ffb749" />
      <path d="M25 103Q51 92 66 75H78Q93 92 119 103C98 136 46 136 25 103Z" fill="#192034" />
      <path d="M54 88L66 75H78L90 88L82 85L75 90L67 85L61 89L61 86Z" fill="#fff8e9" />
      <g fill="#ef4834" stroke="#fff8e9" strokeWidth="5.5" paintOrder="stroke">
        <path d="M45 55H55L52 111H40ZM89 55H99L104 111H92Z" />
      </g>
      <path d="M39 106H53V114H39ZM91 106H105V114H91Z" fill="#192034" />
      <path d="M35 67H109V75H35ZM68 56H76V70H68ZM29 49Q72 58 115 49L111 59Q72 65 33 59Z" fill="#ef4834" />
      <path d="M25 43C55 51 89 51 119 43L116 51Q72 61 28 51Z" fill="#192034" />
      <g fill="#192034">
        <path d="M58 50Q57 42 62 36Q57 32 58 26L57 17Q57 15 59 16L67 21Q72 20 77 21L84 16Q86 15 86 17L85 26Q87 32 81 36Q86 42 85 50Z" />
        <path d="M81 48C101 48 100 38 95 35" fill="none" stroke="#192034" strokeWidth="5.5" strokeLinecap="round" />
      </g>
      <path d="M62 35Q72 39 81 35L82 39Q72 42 61 39Z" fill="#f44b33" />
      <circle cx="72" cy="41" r="3" fill="#ffca4f" />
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
        if (document.querySelector("dialog[open]")) return;
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab") {
        if (document.querySelector("dialog[open]")) return;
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
