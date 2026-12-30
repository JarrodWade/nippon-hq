"use client";

import type { ReactNode } from "react";
import type { IdeaCategory } from "@/lib/contract";

type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-4 w-4"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function DirectionsIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="4.5" y="4.5" width="15" height="15" rx="2" transform="rotate(45 12 12)" />
      <path d="M9 15v-3a1 1 0 0 1 1-1h6m-2.5-2.5L16 11l-2.5 2.5" />
    </Svg>
  );
}

export function MoreIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
    </svg>
  );
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M7 3v4m10-4v4M3 10h18m-13 5h3m2 0h3" />
    </Svg>
  );
}

export function ChatIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.5-4.5a8.5 8.5 0 1 1 15.5-4zM8 11h8" />
    </Svg>
  );
}

export function ReceiptIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2V3zm4 7h6m-6 4h6" />
    </Svg>
  );
}

export function FlightIcon({ className }: IconProps) {
  return (
    <img
      src="/images/icon-flights.png"
      alt=""
      className={`dark-asset-blend pointer-events-none shrink-0 select-none object-contain ${className ?? "h-4 w-4"}`}
    />
  );
}

export function BedIcon({ className }: IconProps) {
  return (
    <img
      src="/images/icon-stays.png"
      alt=""
      className={`dark-asset-blend pointer-events-none shrink-0 select-none object-contain ${className ?? "h-4 w-4"}`}
    />
  );
}

export function PinIcon({ className }: IconProps) {
  return (
    <img
      src="/images/icon-activities.png"
      alt=""
      className={`dark-asset-blend pointer-events-none shrink-0 select-none object-contain ${className ?? "h-4 w-4"}`}
    />
  );
}

export function ForkIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M8 3v7a2 2 0 0 0 2 2v9" />
      <path d="M6 3v5" />
      <path d="M10 3v5" />
      <path d="M16 3v18" />
      <path d="M16 8c2 0 3-1.5 3-4" />
    </Svg>
  );
}

export function CupIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />
      <path d="M16 10h2a2 2 0 0 1 0 4h-2" />
      <path d="M8 3v2M12 3v2" />
    </Svg>
  );
}

export function LandmarkIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 20h16" />
      <path d="M6 20V10l6-5 6 5v10" />
      <path d="M10 20v-5h4v5" />
    </Svg>
  );
}

export function TicketIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" />
    </Svg>
  );
}

export function TrainIcon({ className }: IconProps) {
  return (
    <Svg className={className ?? "h-4 w-4"}>
      <rect x="5" y="4" width="14" height="13" rx="3" />
      <path d="M5 11.5h14" />
      <path d="M9 17l-2 3.5M15 17l2 3.5" />
      <path d="M8 19.5h8" />
      <circle cx="9" cy="14.2" r="0.8" fill="currentColor" />
      <circle cx="15" cy="14.2" r="0.8" fill="currentColor" />
    </Svg>
  );
}

export function ShinkansenAssetIcon({ className }: IconProps) {
  return (
    <img
      src="/images/icon-trains.png"
      alt=""
      className={`dark-asset-blend pointer-events-none shrink-0 select-none object-contain ${className ?? "h-4 w-7"}`}
    />
  );
}

export function FolderIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
    </Svg>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function CategoryIcon({ category, className }: { category: IdeaCategory; className?: string }) {
  if (category === "food") return <ForkIcon className={className} />;
  if (category === "coffee") return <CupIcon className={className} />;
  if (category === "sites") return <LandmarkIcon className={className} />;
  if (category === "travel") return <TrainIcon className={className} />;
  return <TicketIcon className={className} />;
}

export function SectionLabel({
  icon,
  children,
}: {
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
      <span className="text-[var(--ink-muted)]">{icon}</span>
      {children}
    </span>
  );
}
