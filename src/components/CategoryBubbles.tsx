"use client";

import type { ReactNode } from "react";
import { BedIcon, PinIcon, PlaneIcon, PlusIcon, TrainIcon } from "./TripIcons";

export type CategoryBubbleId = "flights" | "stays" | "places" | "days" | "add";

const BUBBLES: { id: CategoryBubbleId; label: string; icon: ReactNode }[] = [
  { id: "flights", label: "Flights", icon: <PlaneIcon className="h-6 w-6" /> },
  { id: "stays", label: "Stays", icon: <BedIcon className="h-6 w-6" /> },
  { id: "places", label: "Activities", icon: <PinIcon className="h-6 w-6" /> },
  { id: "days", label: "Days", icon: <TrainIcon className="h-6 w-6" /> },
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
          className="flex min-h-[44px] min-w-0 flex-1 flex-col items-center gap-1.5"
        >
          <span
            className={`inline-flex h-14 w-14 items-center justify-center rounded-full ${
              bubble.id === "add"
                ? "bg-[var(--ink)] text-[var(--bg)]"
                : "bg-[var(--surface)] text-[var(--ink)]"
            }`}
          >
            {bubble.icon}
          </span>
          <span className="text-[11px] font-semibold text-[var(--ink)]">{bubble.label}</span>
        </button>
      ))}
    </div>
  );
}
