"use client";

import type { ReactNode } from "react";
import { PlusIcon } from "./TripIcons";

export type CategoryBubbleId = "flights" | "stays" | "places" | "days" | "add";

const BUBBLES: { id: CategoryBubbleId; label: string; icon: ReactNode }[] = [
  { id: "flights", label: "Flights", icon: <img src="/images/icon-flights.png" alt="Flights" className="w-6 h-6 object-contain mix-blend-lighten select-none pointer-events-none" /> },
  { id: "stays", label: "Stays", icon: <img src="/images/icon-stays.png" alt="Stays" className="w-6 h-6 object-contain mix-blend-lighten select-none pointer-events-none" /> },
  { id: "places", label: "Activities", icon: <img src="/images/icon-activities.png" alt="Activities" className="w-6 h-6 object-contain mix-blend-lighten select-none pointer-events-none" /> },
  { id: "days", label: "Days", icon: <img src="/images/icon-days.png" alt="Days" className="w-6 h-6 object-contain mix-blend-lighten select-none pointer-events-none" /> },
  { id: "add", label: "Add", icon: <PlusIcon className="h-6 w-6" /> },
];

export function CategoryBubbles({ onPick }: { onPick: (id: CategoryBubbleId) => void }) {
  return (
    <div className="flex items-start justify-between gap-1 px-0.5" role="navigation" aria-label="Trip categories">
      {BUBBLES.map((bubble) => (
        <button
          key={bubble.id}
          type="button"
          onClick={() => onPick(bubble.id)}
          className="group flex min-h-[44px] min-w-0 flex-1 flex-col items-center gap-1.5"
        >
          <span
            className={`inline-flex h-[52px] w-[52px] items-center justify-center rounded-full transition-transform group-active:scale-95 ${
              bubble.id === "add"
                ? "border-none bg-[#FF453A] text-white"
                : "border border-white/[0.08] bg-[#1C1C1E] text-white"
            }`}
          >
            {bubble.icon}
          </span>
          <span className="text-[11px] font-semibold tracking-tight text-[var(--ink)]">{bubble.label}</span>
        </button>
      ))}
    </div>
  );
}
