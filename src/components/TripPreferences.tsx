"use client";

import { useEffect, useState } from "react";
import type { TripMemoryFact } from "@/lib/chat-memory";
import { apiJson } from "./api";
import { iosField } from "./FormBits";

type Change = { action: "share"; fact: string } | { action: "remove"; id: string };
type Preferences = { memory: TripMemoryFact[] };

export function TripPreferences({ tripId, active, draft, setDraft }: {
  tripId: string; active: boolean; draft: string; setDraft: (text: string) => void;
}) {
  const [memory, setMemory] = useState<TripMemoryFact[] | null>(null);
  const [saving, setSaving] = useState<Change | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!active || memory || saving) return;
    const controller = new AbortController();
    setError("");
    void apiJson<Preferences>("/api/messages/memory", {
      headers: { "x-nippon-trip": tripId }, signal: controller.signal,
    }).then(({ memory }) => {
      if (!controller.signal.aborted) setMemory(memory);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load preferences.");
    });
    return () => controller.abort();
  }, [active, memory, saving, tripId, retry]);

  async function update(change: Change) {
    if (saving || !memory) return;
    setSaving(change);
    setError("");
    try {
      const result = await apiJson<Preferences>("/api/messages/memory", {
        method: "POST", headers: { "x-nippon-trip": tripId }, body: JSON.stringify(change),
      });
      setMemory(result.memory);
      if (change.action === "share") setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update preferences.");
    } finally {
      setSaving(null);
    }
  }

  if (!active) return null;
  return (
    <section aria-label="Trip Preferences" className="space-y-3 text-sm text-[var(--ink)]">
      <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">
        Everyone on this trip can see what you share and your name. Grok uses these preferences in trip chats.
      </p>
      {error ? (
        <div role="alert" className="flex items-center justify-between gap-2 text-[var(--danger)]">
          {error}
          {!memory && <button type="button" className="min-h-11 px-2 font-semibold" onClick={() => setRetry(n => n + 1)}>Retry</button>}
        </div>
      ) : null}
      {!memory ? (!error && <p role="status">Loading preferences…</p>) : (
        <>
          <form onSubmit={event => {
            event.preventDefault();
            if (draft.trim()) void update({ action: "share", fact: draft.trim() });
          }} className="space-y-2">
            <textarea {...iosField.sentences} rows={2} maxLength={200} disabled={!!saving}
              value={draft} onChange={event => setDraft(event.target.value)}
              aria-label="New trip preference" placeholder="We prefer quiet hotels near a station."
              className="apple-form-control block w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base placeholder:text-[var(--ink-muted)] focus:border-[var(--tokyo)] focus:outline-none" />
            <button type="submit" disabled={!!saving || !draft.trim()}
              className="min-h-11 w-full rounded-xl bg-[var(--tokyo)] px-3 font-semibold text-black disabled:opacity-50">
              {saving?.action === "share" ? "Sharing…" : "Share with everyone on this trip"}
            </button>
          </form>
          <p role="status" className="text-xs font-semibold text-[var(--ink-muted)]">
            {memory.length ? `Shared preferences · ${memory.length}` : "No preferences shared yet."}
          </p>
          {memory.length > 0 && (
            <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              {memory.map(row => (
                <li key={row.id} className="flex items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <p>{row.fact}</p>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">Shared by {row.saidBy}</p>
                  </div>
                  {row.canRemove && (
                    <button type="button" disabled={!!saving} aria-label={`Remove preference ${row.fact}`}
                      className="min-h-11 shrink-0 px-1 text-xs font-semibold text-[var(--danger)] disabled:opacity-50"
                      onClick={() => void update({ action: "remove", id: row.id })}>
                      {saving?.action === "remove" && saving.id === row.id ? "Removing…" : "Remove"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
