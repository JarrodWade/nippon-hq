"use client";

import { useEffect, useState } from "react";
import { calendarDateInZone } from "@/lib/dates";

// Device calendar days drive both trip lists and Journey. Booking clocks stay local to each stop.
export function useJourneyClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      // Booking clocks have minute precision. Refresh at each minute and on return.
      timer = window.setTimeout(tick, 60_000 - current.getTime() % 60_000);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
      window.removeEventListener("focus", tick);
    };
  }, []);

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Chat can have a trip on its first render. Journey still waits for a mounted
  // clock before resolving a date deep link or folding earlier days.
  return { now, zone, today: calendarDateInZone(zone, now ?? new Date()) };
}
