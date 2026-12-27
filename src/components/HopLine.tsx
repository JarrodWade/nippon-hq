"use client";

import { useEffect, useState } from "react";
import { mapsDirUrl } from "@/lib/hop";
import { apiJson } from "./api";
import { TrainIcon } from "./TripIcons";

const hopClass = "flex min-h-[44px] items-center gap-1.5 px-2 text-[11px] font-semibold text-[var(--ink-muted)]";

export function MapsDirLink({ from, to, toLabel }: { from: string; to: string; toLabel?: string }) {
  if (!from.trim() || !to.trim() || from.trim() === to.trim()) return null;
  return (
    <a href={mapsDirUrl(from, to)} target="_blank" rel="noopener noreferrer" className={hopClass}>
      <TrainIcon className="h-3.5 w-3.5 shrink-0" />
      Maps to {toLabel ?? to}
    </a>
  );
}

export function HopLine({ from, to, toLabel }: { from: string; to: string; toLabel?: string }) {
  const [label, setLabel] = useState("Transit");
  const [href, setHref] = useState(mapsDirUrl(from, to));

  useEffect(() => {
    let cancelled = false;
    setLabel("Transit");
    setHref(mapsDirUrl(from, to));
    void apiJson<{ minutes: number | null; km: number | null; mapsUrl: string }>(
      `/api/hop?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
      .then((hop) => {
        if (cancelled) return;
        setHref(hop.mapsUrl);
        if (hop.minutes) setLabel(`${hop.minutes} min drive${hop.km ? ` · ${hop.km} km` : ""}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={hopClass}>
      {label === "Transit" && <TrainIcon className="h-3.5 w-3.5 shrink-0" />}
      {label} to {toLabel ?? to}
    </a>
  );
}
