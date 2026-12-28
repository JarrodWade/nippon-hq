"use client";

import { useContext, useEffect, useState } from "react";
import { checkId, type JourneyCheck } from "@/lib/journey-checks";
import { TransitContext } from "./JourneyTransfer";
import type { Actions } from "./JourneyCards";

export function DayCheck({ date, actions }: { date: string; actions: Actions }) {
  const context = useContext(TransitContext);
  const checks = context?.checks?.get(date);
  if (!context?.now || !checks?.some(check => check.until > context.now!)) return null;
  const key = "nhq:day-checks:" + checkId([context.scope]);
  return <CheckList key={key} storageKey={key} date={date} checks={checks} now={context.now} actions={actions} />;
}

function readHidden(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids) ? ids.slice(-100).filter(item => typeof item === "string") : [];
  } catch { return []; }
}

function CheckList({ storageKey, date, checks, now, actions }: {
  storageKey: string; date: string; checks: JourneyCheck[]; now: number; actions: Actions;
}) {
  const [hidden, setHidden] = useState<string[]>(() => readHidden(storageKey));
  useEffect(() => {
    function reload(event: StorageEvent) {
      if (event.key === storageKey) setHidden(readHidden(storageKey));
    }
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [storageKey]);
  const visible = checks.filter(c => c.until > now && !hidden.includes(c.id));
  if (!visible.length) return null;

  return <details className="mb-2 rounded-xl border-l-4 border-[var(--rail-amber)] bg-[var(--surface-elevated)] px-3 text-xs">
    <summary className="min-h-11 cursor-pointer py-3.5 font-bold">
      {visible[0].title}{visible.length > 1 && " · +" + (visible.length - 1)}
    </summary>
    {visible.map(check => <div key={check.id} className="border-t border-[var(--border)] pt-2">
      <p className="break-words leading-relaxed">{check.detail}</p>
      <div className="flex flex-wrap items-center gap-x-3">
        {check.items.map((item, index) =>
          <button key={item.key} type="button" className="journey-action max-w-full" disabled={actions.busy}
            onClick={() => actions.edit(item.kind === "flight" ? item.flight : item.kind === "train" ? item.train : item.idea)}>
            <span className="truncate">{check.kind === "duplicate" ? "Review ticket " + (index + 1) : "Review " + item.label}</span>
          </button>)}
        {check.kind === "night" && actions.addStay && <button type="button" className="journey-action" onClick={() => actions.addStay?.(date)}>Add stay</button>}
        <button type="button" aria-label={"Dismiss " + check.title} className="ml-auto min-h-11 font-semibold text-[var(--ink-secondary)]"
          onClick={() => {
            const ids = [...new Set([...readHidden(storageKey), ...hidden, check.id])].slice(-100);
            setHidden(ids);
            try { localStorage.setItem(storageKey, JSON.stringify(ids)); } catch { /* session only */ }
            document.getElementById("day-" + date)?.focus({ preventScroll: true });
          }}>Dismiss</button>
      </div>
    </div>)}
  </details>;
}
