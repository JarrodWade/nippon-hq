"use client";

import { useRef, useState } from "react";
import { apiJson } from "./api";
import type { TripMemoryFact } from "./chat-wait";

export function SharedNotes({ memory, onChange }: {
  memory: TripMemoryFact[];
  onChange: (memory: TripMemoryFact[]) => void;
}) {
  const [fact, setFact] = useState("");
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const serial = useRef(0);

  async function update(action?: { action: "share"; fact: string } | { action: "remove"; id: string }) {
    const request = ++serial.current;
    setError("");
    if (action) setBusy(true);
    try {
      const result = await apiJson<{ memory: TripMemoryFact[]; usage?: typeof usage }>(
        "/api/messages/memory", action ? { method: "POST", body: JSON.stringify(action) } : undefined,
      );
      if (request !== serial.current) return;
      onChange(result.memory);
      if (result.usage) setUsage(result.usage);
      if (action?.action === "share") setFact("");
    } catch (err) {
      if (request === serial.current) setError(err instanceof Error ? err.message : "Could not load notes.");
    } finally {
      if (action) setBusy(false);
    }
  }

  return (
    <details className="mb-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)]"
      onToggle={e => { if (e.currentTarget.open && !busy) void update(); }}>
      <summary className="min-h-11 cursor-pointer py-3 text-xs font-bold">
        Shared notes · {memory.length} <span className="font-normal text-[var(--ink-muted)]"> · Your Grok usage</span>
      </summary>
      <p className="text-xs text-[var(--ink-muted)]">
        Your messages are private. Everyone on this trip can see these notes and your name. Grok uses them in trip chats.
      </p>
      <ul className="divide-y divide-[var(--border)]">
        {memory.map(row => (
          <li key={row.id} className="flex min-h-11 items-center gap-2 py-1">
            <span className="min-w-0 flex-1 break-words">{row.fact} <span className="text-xs text-[var(--ink-muted)]">· {row.saidBy}</span></span>
            {row.canRemove && <button type="button" className="min-h-11 text-xs font-bold text-[var(--danger)]" disabled={busy}
              aria-label={"Remove shared note " + row.fact} onClick={() => void update({ action: "remove", id: row.id })}>Remove</button>}
          </li>
        ))}
      </ul>
      <textarea rows={2} maxLength={200} disabled={busy} value={fact} onChange={e => setFact(e.target.value)}
        aria-label="New shared note" placeholder="Add a note for everyone"
        className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 text-base" />
      <button type="button" disabled={busy || !fact.trim()} onClick={() => void update({ action: "share", fact })}
        className="min-h-11 font-bold text-[var(--tokyo)] disabled:opacity-50">Share with everyone on this trip</button>
      {error && <p role="alert" className="mb-2 text-xs text-[var(--danger)]">{error}</p>}
      {usage && <p className="mb-3 text-xs text-[var(--ink-muted)]">Your Grok requests in the last 24 hours · {usage.used} of {usage.limit} reserved across trips and imports. One reply can use several requests.</p>}
    </details>
  );
}
