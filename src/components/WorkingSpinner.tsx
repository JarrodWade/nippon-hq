"use client";

import { useEffect, useRef } from "react";

const TURN_MS = 800;

/** Angle for a working spinner. Uses wall-clock time so a remount keeps turning. */
export function spinAngle(now: number, turnMs = TURN_MS): number {
  const turn = ((now % turnMs) + turnMs) % turnMs;
  return (turn / turnMs) * 360;
}

export function WorkingSpinner({ className }: { className: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    const tick = (now: number) => {
      node.style.transform = `rotate(${spinAngle(now)}deg)`;
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <span ref={ref} aria-hidden="true" className={`working-spinner ${className}`} />;
}
