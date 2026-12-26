"use client";

import { useEffect } from "react";
import { tripIdFromPath } from "./api";

type Observation = {
  id: string;
  surface: "review" | "folder" | "idea" | "stay" | "flight" | "train";
  kind?: string | null;
  index?: number;
};

const pending = new Map<string, Set<string>>();

function flush(trip: string, rows: Set<string>) {
  pending.delete(trip);
  const batch = [...rows];
  while (batch.length) {
    void fetch("/api/import/render", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nippon-trip": trip },
      body: "[" + batch.splice(0, 50).join(",") + "]",
      keepalive: true,
    }).catch(() => {});
  }
}

// Mount observation only. Never block navigation or redirect on telemetry errors.
export function RenderObservation({ id, surface, kind, index }: Observation) {
  useEffect(() => {
    const trip = tripIdFromPath();
    if (!trip || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const rows = pending.get(trip) ?? new Set<string>();
    if (!pending.has(trip)) {
      pending.set(trip, rows);
      queueMicrotask(() => flush(trip, rows));
    }
    rows.add(JSON.stringify({ id, surface, kind: kind ?? undefined, index }));
  }, [id, surface, kind, index]);
  return null;
}
