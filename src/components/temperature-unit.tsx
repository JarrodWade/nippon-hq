"use client";

import { useEffect, useState } from "react";
import { isTemperatureUnit, TEMPERATURE_SESSION_KEY, type TemperatureUnit } from "@/lib/temperature";

function key(id: string) {
  return TEMPERATURE_SESSION_KEY + ":" + id;
}

export function clearTemperatureOverride(id: string) {
  try { sessionStorage.removeItem(key(id)); } catch { /* Storage may be disabled. */ }
}

// One hook per Journey. A temporary change in the sheet updates every day, only for this traveler.
export function useTemperatureUnit(id: string, profile: TemperatureUnit | undefined, us: boolean) {
  const base = profile ?? (us ? "f" : "c");
  const [override, setOverride] = useState<TemperatureUnit>();
  useEffect(() => {
    setOverride(undefined);
    try {
      const [previous, unit] = (sessionStorage.getItem(key(id)) ?? "").split(":");
      if (previous === base && isTemperatureUnit(unit)) setOverride(unit);
    } catch { /* In-memory changes still work. */ }
  }, [id, base]);

  const unit = override ?? base;
  return {
    unit,
    toggle() {
      const next = unit === "c" ? "f" : "c";
      setOverride(next);
      try { sessionStorage.setItem(key(id), base + ":" + next); } catch { /* In-memory only. */ }
    },
  };
}
