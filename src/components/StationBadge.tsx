"use client";

import type { ReactNode } from "react";
import { formatStationNumber } from "./city-theme";
import { tokenizeTextWithUrls } from "./safe-url";

export function NipponLogoBadge({ size = 38 }: { size?: number }) {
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
  size = 42,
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
        border: `3.5px solid ${colorVar}`,
        lineHeight: 1,
      }}
    >
      <span className="text-[9px] font-bold tracking-wider" style={{ color: colorVar }}>
        {cityCode}
      </span>
      <span className="text-[14px] font-extrabold tabular-nums">
        {formatStationNumber(dayNumber)}
      </span>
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

export function ModalSheet({
  open,
  title,
  subtitle,
  onClose,
  dismissible = true,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose?: () => void;
  dismissible?: boolean;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (dismissible && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--bg)] border-t border-[var(--border)] shadow-2xl sm:rounded-3xl sm:border safe-bottom">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)]/95 px-5 py-4 backdrop-blur-md">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold tracking-tight text-[var(--ink)]">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{subtitle}</p>
            ) : null}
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
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
