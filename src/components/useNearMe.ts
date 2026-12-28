"use client";

import { useEffect, useRef, useState } from "react";
import type { Idea } from "@/lib/contract";
import { FIX_LIFETIME, measurePins, savedPin, type NearbyFix } from "@/lib/nearby";

export function useNearMe(ideas: Idea[], scope: string) {
  const [fix, setFix] = useState<NearbyFix>();
  const [message, setMessage] = useState("");
  const [locating, setLocating] = useState(false);
  const [limit, setLimit] = useState(0);
  const request = useRef(0);
  const empty = !ideas.length;

  function clear(reason = "") {
    request.current++;
    setFix(undefined);
    setMessage(reason);
    setLocating(false);
    setLimit(0);
  }

  useEffect(() => {
    clear();
    return () => { request.current++; };
  }, [scope, empty]);

  useEffect(() => {
    if (!fix && !locating) return;
    const expire = () => clear("Location expired. Tap Near me to update.");
    const hide = () => { if (document.hidden) clear(); };
    const timer = window.setTimeout(fix ? expire : () => clear("Location timed out. Try again or use Directions."),
      fix ? Math.max(0, fix.at + FIX_LIFETIME - Date.now()) : 18_000);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
    };
  }, [fix, locating]);

  function locate() {
    if (!ideas.some(idea => savedPin(idea.mapUrl))) {
      clear("No saved coordinates yet. Add a Google Maps pin with coordinates to an activity. Directions still work by name.");
      return;
    }
    const id = ++request.current;
    setMessage("");
    setLocating(true);
    setFix(undefined);
    function fail(error?: GeolocationPositionError) {
      if (id !== request.current) return;
      clear(error?.code === 1
        ? "Location denied. Allow location in your browser or device settings, or use Directions."
        : "Location unavailable. Try again or use Directions.");
    }
    try {
      navigator.geolocation.getCurrentPosition(position => {
        if (id !== request.current || document.hidden) return;
        const reading = measurePins(ideas, position, Date.now());
        if (!reading) return clear("Location too old or imprecise. Try again outside or use Directions.");
        setFix(reading);
        setLocating(false);
      }, fail, { maximumAge: 0, timeout: 12_000, enableHighAccuracy: true });
    } catch {
      fail();
    }
  }

  return { fix, locating, locate, clear, message, limit, setLimit };
}
