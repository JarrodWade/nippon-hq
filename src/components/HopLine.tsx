"use client";

import { useEffect, useState } from "react";
import { apiJson } from "./api";

export function HopLine({ from, to, toLabel }: { from: string; to: string; toLabel?: string }) {
  const [label, setLabel] = useState("Route");
  const [href, setHref] = useState(
    `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=transit`,
  );

  useEffect(() => {
    let cancelled = false;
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
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex min-h-[36px] items-center px-2 text-[11px] font-semibold text-[var(--ink-muted)]"
    >
      {label} to {toLabel ?? to}
    </a>
  );
}
