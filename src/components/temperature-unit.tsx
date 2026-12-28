"use client";

import { useCallback, useEffect, useState } from "react";
import {
  isTemperatureUnit,
  parseTemperatureUnit,
  TEMPERATURE_SESSION_KEY,
  type TemperatureUnit,
} from "@/lib/temperature";
import { apiJson } from "./api";

const listeners = new Set<() => void>();

let profileDefault: TemperatureUnit = "c";
let sessionOverride: TemperatureUnit | null = null;
let loadStarted = false;

function readSessionOverride(): TemperatureUnit | null {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(TEMPERATURE_SESSION_KEY);
    return isTemperatureUnit(value) ? value : null;
  } catch {
    return null;
  }
}

function writeSessionOverride(unit: TemperatureUnit | null): void {
  if (typeof window === "undefined") return;
  try {
    if (unit) sessionStorage.setItem(TEMPERATURE_SESSION_KEY, unit);
    else sessionStorage.removeItem(TEMPERATURE_SESSION_KEY);
  } catch {
    // Private mode can block sessionStorage; the in-memory override still lasts for this page.
  }
}

function currentUnit(us = false): TemperatureUnit {
  return sessionOverride ?? (us ? "f" : profileDefault);
}

function notify(): void {
  for (const listener of listeners) listener();
}

function ensureLoaded(): void {
  if (loadStarted || typeof window === "undefined") return;
  loadStarted = true;
  sessionOverride = readSessionOverride();
  notify();
  void apiJson<{ profile: { temperatureUnit?: unknown } | null }>("/api/profile")
    .then((data) => {
      profileDefault = parseTemperatureUnit(data.profile?.temperatureUnit);
      notify();
    })
    .catch(() => undefined);
}

export function setProfileTemperatureDefault(unit: TemperatureUnit): void {
  profileDefault = unit;
  sessionOverride = null;
  writeSessionOverride(null);
  notify();
}

export function useTemperatureUnit(us = false): {
  unit: TemperatureUnit;
  toggle: () => void;
} {
  const [unit, setUnit] = useState<TemperatureUnit>(() => currentUnit(us));

  useEffect(() => {
    const sync = () => setUnit(currentUnit(us));
    listeners.add(sync);
    ensureLoaded();
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, [us]);

  const toggle = useCallback(() => {
    const next: TemperatureUnit = currentUnit(us) === "c" ? "f" : "c";
    sessionOverride = next;
    writeSessionOverride(next);
    notify();
  }, [us]);

  return { unit, toggle };
}
